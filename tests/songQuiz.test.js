const assert = require("node:assert/strict");
const { test } = require("node:test");
const QuizDay = require("../databases/songQuizDay");
const QuizPlayer = require("../databases/songQuizPlayer");
const EconomyDaily = require("../databases/economyDaily");
const UserCoins = require("../databases/kingcoin");
const usage = require("../handlers/usage");
usage.recordGamePlayed = () => {};
const { createSongQuiz } = require("../dashboard/songQuiz");
const { createSongPreviews } = require("../handlers/songPreviews");

const query = (value) => { const chain = { sort: () => chain, limit: () => chain, lean: async () => value }; return chain; };

function setup(t, { missing = [] } = {}) {
  const state = { day: null, player: null, coins: 0, guesses: 0, clips: [], time: Date.parse("2026-12-28T15:00:00Z") };
  t.mock.method(QuizDay, "findOne", ({ day }) => query(state.day?.day === day ? state.day : null));
  t.mock.method(QuizDay, "find", () => query(state.day ? [state.day] : []));
  t.mock.method(QuizDay, "create", async (day) => { state.day = day; return day; });
  t.mock.method(QuizPlayer, "findOne", () => query(state.player && structuredClone(state.player)));
  t.mock.method(QuizPlayer, "updateOne", async (filter, { $set, $inc = {} }) => {
    const daily = state.player?.daily;
    const matches = typeof filter["daily.day"] === "string"
      ? daily?.day === filter["daily.day"] && daily.status === "playing" && daily.tries.length === filter["daily.tries"].$size
      : daily?.day !== filter["daily.day"].$ne;
    if (!matches) return { matchedCount: 0, upsertedCount: 0 };
    state.player = { points: 0, games: 0, wins: 0, streak: 0, bestStreak: 0, ...state.player, ...structuredClone($set) };
    for (const [name, amount] of Object.entries($inc)) state.player[name] += amount;
    return { matchedCount: 1 };
  });
  t.mock.method(EconomyDaily, "findOneAndUpdate", () => ({ lean: async () => ({ _id: 1, guesses: state.guesses += 1 }) }));
  t.mock.method(UserCoins, "updateOne", async (_filter, { $inc }) => { state.coins += $inc?.coins || 0; return { modifiedCount: 0 }; });
  t.mock.method(UserCoins, "findOne", () => query(null));
  const previews = {
    find: async ({ title }) => (missing.includes(title) ? null : { url: title, cover: "capa", link: "link" }),
    readClip: async ({ url }, seconds) => { state.clips.push([url, seconds]); return Buffer.alloc(1); },
  };
  return { state, quiz: createSongQuiz({ client: {}, previews, now: () => state.time }) };
}

test("a resposta só sai no fim, e acertar antes vale mais pontos e moedas", async (t) => {
  const { quiz, state } = setup(t);
  const start = await quiz.getDaily("5");
  assert.equal(start.number, 1);
  assert.equal(start.round.answer, null);
  assert.ok(!JSON.stringify(start).includes(state.day.title));
  assert.equal(start.nextIn, 12 * 3600);

  const { day } = start;
  const skipped = await quiz.guessDaily("5", { day, attempt: 0, guess: "" });
  assert.deepEqual([skipped.round.status, skipped.round.tries, skipped.round.answer], ["playing", [""], null]);
  const won = await quiz.guessDaily("5", { day, attempt: 1, guess: state.day.title.toUpperCase() });
  assert.deepEqual([won.round.status, won.round.points, won.coins, won.stats.streak], ["won", 8, 160, 1]);
  assert.equal(won.round.answer.title, state.day.title);
  assert.equal(state.coins, 160);
});

test("clique repetido não gasta tentativa nem paga duas vezes", async (t) => {
  const { quiz, state } = setup(t);
  const { day } = await quiz.getDaily("5");
  await quiz.guessDaily("5", { day, attempt: 0, guess: "nada" });
  assert.equal((await quiz.guessDaily("5", { day, attempt: 0, guess: "nada" })).round.tries.length, 1);
  await Promise.all([1, 2].map(() => quiz.guessDaily("5", { day, attempt: 1, guess: state.day.title })));
  assert.equal(state.coins, 160);
  assert.equal(state.player.games, 1);
});

test("cinco erros encerram, e a sequência continua no dia seguinte e zera depois de um dia parado", async (t) => {
  const { quiz, state } = setup(t);
  const lose = async () => {
    const { day } = await quiz.getDaily("5");
    let result;
    for (let attempt = 0; attempt < 5; attempt += 1) result = await quiz.guessDaily("5", { day, attempt, guess: "" });
    return result;
  };
  const first = await lose();
  assert.deepEqual([first.round.status, first.coins, first.stats.streak], ["lost", 0, 1]);
  const old = first.day;
  state.time += 24 * 3600 * 1000;
  await assert.rejects(quiz.guessDaily("5", { day: old, attempt: 0, guess: "x" }), /mudou/);
  assert.equal((await lose()).stats.streak, 2);
  assert.equal(state.day.number, 2);
  state.time += 2 * 24 * 3600 * 1000;
  assert.equal((await quiz.getDaily("5")).stats.streak, 0);
  assert.equal((await lose()).stats.streak, 1);
});

test("quem está logado só recebe o trecho que já liberou", async (t) => {
  const { quiz, state } = setup(t);
  const { day } = await quiz.getDaily("5");
  await quiz.getDailyClip("5", { day, attempt: 4 });
  await quiz.guessDaily("5", { day, attempt: 0, guess: "" });
  await quiz.getDailyClip("5", { day, attempt: 4 });
  assert.deepEqual(state.clips.map(([, seconds]) => seconds), [1, 2]);
});

test("visitante joga sem gravar nada", async (t) => {
  const { quiz, state } = setup(t);
  const { day } = await quiz.getDaily(null);
  assert.equal((await quiz.guessAsGuest({ day, attempt: 0, guess: "nada" })).round.answer, null);
  assert.equal((await quiz.guessAsGuest({ day, attempt: 2, guess: state.day.title })).round.points, 6);
  assert.equal((await quiz.guessAsGuest({ day, attempt: 4, guess: "" })).round.answer.title, state.day.title);
  assert.equal(state.player, null);
  assert.equal(state.coins, 0);
});

test("o treino tem quatro opções diferentes, avança uma música por vez e paga dentro do limite do dia", async (t) => {
  const { quiz, state } = setup(t);
  const practice = await quiz.startPractice("5", { theme: "rock", mode: "escolher", total: 5 });
  assert.equal(new Set(practice.options.map(({ title }) => title)).size, 4);
  assert.equal(practice.round.answer, null);
  const { id } = practice;
  let current = practice;
  for (let number = 1; number <= 5; number += 1) {
    if (number === 5) state.guesses = 20;
    await quiz.getPracticeClip("5", { id, attempt: 0 });
    current = await quiz.guessPractice("5", { id, number, attempt: 0, guess: state.clips.at(-1)[0] });
    assert.equal(current.round.status, "won");
    if (number < 5) [current] = await Promise.all([1, 2].map(() => quiz.nextPractice("5", { id, number })));
    if (number < 5) assert.equal(current.number, number + 1);
  }
  assert.deepEqual([current.finished, current.score, current.hits, current.coins], [true, 50, 5, 40]);
  await assert.rejects(quiz.guessPractice("6", { id, number: 1, attempt: 0, guess: "" }), /terminou/);
});

test("a prévia certa é escolhida, sem versão ao vivo, e o trecho é cortado mesmo se o servidor ignorar o pedido", async () => {
  const requests = [];
  const track = (title, artist, preview) => ({ title, artist: { name: artist }, preview, album: { cover_big: "capa" }, link: "link" });
  const previews = createSongPreviews({ fetch: async (url, options) => {
    requests.push([String(url), options.headers?.range]);
    if (String(url).startsWith("https://api.deezer.com")) {
      return Response.json({ data: [
        track("Numb (Live)", "Linkin Park", "https://cdnt-preview.dzcdn.net/a.mp3"), track("Numb", "Outra Banda", "https://cdnt-preview.dzcdn.net/b.mp3"),
        track("Numb", "Linkin Park", "https://dzcdn.net.exemplo.com/c.mp3"), track("Numb", "Linkin Park", "https://cdnt-preview.dzcdn.net/d.mp3"),
      ] });
    }
    return new Response(Buffer.alloc(400000));
  } });
  const song = { title: "Numb", artist: "Linkin Park" };
  const preview = await previews.find(song);
  assert.equal(preview.url, "https://cdnt-preview.dzcdn.net/d.mp3");
  await previews.find(song);
  assert.equal(requests.length, 1);
  assert.equal((await previews.readClip(preview, 2)).length, 36000);
  assert.equal(requests[1][1], "bytes=0-35999");
});
