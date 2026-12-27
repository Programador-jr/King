/** Regras do quiz do site: música do dia, treino e ranking. O navegador só descobre a resposta no fim. */
const economy = require("../botconfig/economy.json");
const QuizDay = require("../databases/songQuizDay");
const QuizPlayer = require("../databases/songQuizPlayer");
const { dayKey, payCoins, payGuess, recordGame } = require("../handlers/economyProgress");
const { getSongs, isCorrectGuess, themes } = require("../handlers/guessSong");
const { describePerson } = require("../handlers/profile");
const { createSongPreviews } = require("../handlers/songPreviews");

const GAME = "quiz";
/** Segundos de cada trecho e os pontos de quem acerta nele. */
const CLIPS = [1, 2, 4, 8, 16];
const POINTS = [10, 8, 6, 4, 3];
const MODES = ["escolher", "digitar"];
const TOTALS = [5, 10, 20];
const OPTIONS = 4;
const RANKING_SIZE = 20;
const MAX_GUESS_LENGTH = 100;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Um treino parado por esse tempo é descartado. */
const PRACTICE_TTL_MS = 60 * 60 * 1000;
/** Músicas recentes não voltam como música do dia. */
const DAYS_WITHOUT_REPEAT = 90;
const MAX_FAILURES = 4;

/** Erro com um texto pronto para quem está jogando. */
class QuizError extends Error {}

const cleanGuess = (value) => String(value || "").trim().slice(0, MAX_GUESS_LENGTH);
const isDuplicate = (error) => error?.code === 11000;

function createSongQuiz({ client, previews = createSongPreviews(), now = Date.now, random = Math.random }) {
  const practices = new Map();
  let today = null;

  const currentDay = () => dayKey(new Date(now()));
  const shuffle = (items) => {
    const list = [...items];
    for (let index = list.length - 1; index > 0; index -= 1) {
      const other = Math.floor(random() * (index + 1));
      [list[index], list[other]] = [list[other], list[index]];
    }
    return list;
  };

  /** Primeira música da lista que tem prévia agora. As que ficam para trás saem da lista. */
  async function takePlayable(songs) {
    for (let failures = 0; failures < MAX_FAILURES && songs.length; failures += 1) {
      const song = songs.shift();
      if (await previews.find(song)) return song;
    }
    throw new QuizError("Os trechos estão fora do ar agora. Tente de novo em instantes.");
  }

  async function getDay() {
    const day = currentDay();
    if (today?.day === day) return today;
    let found = await QuizDay.findOne({ day }).lean();
    if (!found) {
      const recent = await QuizDay.find().sort({ number: -1 }).limit(DAYS_WITHOUT_REPEAT).lean();
      const used = new Set(recent.map(({ title }) => title));
      const songs = shuffle(getSongs());
      const song = await takePlayable([...songs.filter(({ title }) => !used.has(title)), ...songs.filter(({ title }) => used.has(title))]);
      try {
        found = await QuizDay.create({ day, number: (recent[0]?.number || 0) + 1, ...song });
      } catch (error) {
        // Duas pessoas abriram o dia juntas: vale a música de quem chegou antes.
        if (!isDuplicate(error)) throw error;
        found = await QuizDay.findOne({ day }).lean();
      }
    }
    today = { day, number: found.number, title: found.title, artist: found.artist };
    return today;
  }

  /** A resposta só acompanha a partida depois do fim. */
  async function describeAnswer(song) {
    const preview = await previews.find(song).catch(() => null);
    return { title: song.title, artist: song.artist, cover: preview?.cover || null, link: preview?.link || null };
  }
  async function describeRound(song, { status, tries, points }) {
    return { status, tries, points, answer: status === "playing" ? null : await describeAnswer(song) };
  }
  const nextDayIn = (day) => Math.max(0, Math.ceil((Date.parse(`${day}T00:00:00-03:00`) + DAY_MS - now()) / 1000));

  /** Aplica um palpite ou pulo. Devolve a rodada nova, sem mexer na antiga. */
  function play(round, song, guess) {
    if (guess && isCorrectGuess(guess, song)) return { ...round, status: "won", points: POINTS[round.tries.length] };
    const tries = [...round.tries, guess];
    return { ...round, tries, status: tries.length >= CLIPS.length ? "lost" : "playing", points: 0 };
  }

  async function readClip(song, index) {
    const preview = await previews.find(song);
    if (!preview) throw new QuizError("O trecho desta música saiu do ar. Tente de novo em instantes.");
    return previews.readClip(preview, CLIPS[index]);
  }
  const lastClip = (round) => (round.status === "playing" ? round.tries.length : CLIPS.length - 1);

  // Música do dia
  const EMPTY = { status: "playing", tries: [], points: 0 };
  const readRound = (player, day) => (player?.daily?.day === day ? { status: player.daily.status, tries: [...player.daily.tries], points: player.daily.points } : EMPTY);
  const describeStats = (player, day) => {
    // A sequência só vale enquanto a pessoa jogou hoje ou ontem.
    const alive = player && [day, dayKey(new Date(Date.parse(`${day}T12:00:00-03:00`) - DAY_MS))].includes(player.lastDay);
    return { points: player?.points || 0, games: player?.games || 0, wins: player?.wins || 0, streak: alive ? player.streak : 0, bestStreak: player?.bestStreak || 0 };
  };

  async function getDaily(userId) {
    const song = await getDay();
    const header = { day: song.day, number: song.number, nextIn: nextDayIn(song.day) };
    if (!userId) return { ...header, round: EMPTY, stats: null };
    const player = await QuizPlayer.findOne({ userId }).lean();
    return { ...header, round: await describeRound(song, readRound(player, song.day)), stats: describeStats(player, song.day) };
  }

  async function getTodaySong(day) {
    const song = await getDay();
    if (day !== song.day) throw new QuizError("A música do dia mudou. Atualize a página para jogar a nova.");
    return song;
  }

  async function guessDaily(userId, { day, attempt, guess }) {
    const song = await getTodaySong(day);
    const player = await QuizPlayer.findOne({ userId }).lean();
    const before = readRound(player, song.day);
    // Clique repetido ou outra aba: devolve a partida como ela está, sem gastar outra tentativa.
    if (before.status !== "playing" || before.tries.length !== attempt) return getDaily(userId);
    const round = play(before, song, cleanGuess(guess));
    const update = { $set: { daily: { day: song.day, ...round } } };
    if (round.status !== "playing") {
      const streak = describeStats(player, song.day).streak + 1;
      Object.assign(update.$set, { lastDay: song.day, streak, bestStreak: Math.max(streak, player?.bestStreak || 0) });
      update.$inc = { games: 1, wins: round.status === "won" ? 1 : 0, points: round.points };
    }
    const first = player?.daily?.day !== song.day;
    const filter = first
      ? { userId, "daily.day": { $ne: song.day } }
      : { userId, "daily.day": song.day, "daily.status": "playing", "daily.tries": { $size: attempt } };
    try {
      const saved = await QuizPlayer.updateOne(filter, update, { upsert: first });
      if (!saved.matchedCount && !saved.upsertedCount) return getDaily(userId);
    } catch (error) {
      if (isDuplicate(error)) return getDaily(userId);
      throw error;
    }
    if (round.status !== "playing") recordGame(userId, GAME);
    const coins = round.points ? await payCoins(userId, round.points * economy.quiz.dailyPerPoint) : 0;
    return { ...await getDaily(userId), coins };
  }

  /** Visitante: a partida fica no navegador dele e não vale pontos nem moedas. */
  async function guessAsGuest({ day, attempt, guess }) {
    const song = await getTodaySong(day);
    const text = cleanGuess(guess);
    const round = play({ ...EMPTY, tries: Array(attempt).fill("") }, song, text);
    return { correct: round.status === "won", round: { ...await describeRound(song, round), tries: undefined } };
  }

  async function getDailyClip(userId, { day, attempt }) {
    const song = await getTodaySong(day);
    const limit = userId ? lastClip(readRound(await QuizPlayer.findOne({ userId }).lean(), song.day)) : CLIPS.length - 1;
    return readClip(song, Math.min(attempt, limit));
  }

  // Treino
  const listOptions = (song, theme) => {
    const others = shuffle(getSongs(theme)).filter(({ title }) => title !== song.title);
    // Artistas diferentes primeiro, para a opção certa não se destacar.
    const artists = new Set([song.artist]);
    const varied = others.filter(({ artist }) => !artists.has(artist) && artists.add(artist));
    return shuffle([song, ...varied.slice(0, OPTIONS - 1)]).map(({ title, artist }) => ({ title, artist }));
  };
  const nextRound = async (practice) => {
    const song = await takePlayable(practice.songs);
    Object.assign(practice, { song, round: EMPTY, number: practice.number + 1, options: practice.mode === "escolher" ? listOptions(song, practice.theme) : null });
  };
  const describePractice = async (practice) => ({
    id: practice.id, number: practice.number, total: practice.total, mode: practice.mode, options: practice.options,
    score: practice.score, hits: practice.hits, coins: practice.coins, finished: practice.finished,
    round: await describeRound(practice.song, practice.round),
  });
  const getPractice = (userId, id) => {
    const practice = practices.get(userId);
    if (!practice || practice.id !== id) throw new QuizError("Este treino já terminou. Comece outro.");
    practice.at = now();
    return practice;
  };

  async function startPractice(userId, { theme, mode, total }) {
    for (const [id, { at }] of practices) if (now() - at > PRACTICE_TTL_MS) practices.delete(id);
    const chosen = Object.hasOwn(themes, theme) ? theme : null;
    const practice = {
      id: `${now().toString(36)}${Math.floor(random() * 1e9).toString(36)}`, at: now(), theme: chosen,
      mode: MODES.includes(mode) ? mode : MODES[0], total: TOTALS.includes(total) ? total : TOTALS[0],
      songs: shuffle(getSongs(chosen)), number: 0, score: 0, hits: 0, coins: 0, finished: false,
    };
    await nextRound(practice);
    practices.set(userId, practice);
    return describePractice(practice);
  }

  async function guessPractice(userId, { id, number, attempt, guess }) {
    const practice = getPractice(userId, id);
    if (practice.number !== number || practice.round.status !== "playing" || practice.round.tries.length !== attempt) return describePractice(practice);
    practice.round = play(practice.round, practice.song, cleanGuess(guess));
    const { status, points } = practice.round;
    if (status !== "playing" && practice.number >= practice.total) {
      practice.finished = true;
      recordGame(userId, GAME);
    }
    let earned = 0;
    if (status === "won") {
      practice.score += points;
      practice.hits += 1;
      const perPoint = practice.mode === "digitar" ? economy.quiz.typedPerPoint : economy.quiz.choicePerPoint;
      earned = await payGuess(userId, points * perPoint, economy.guess.maxPaidPerDay);
      practice.coins += earned;
    }
    return { ...await describePractice(practice), earned };
  }

  async function nextPractice(userId, { id, number }) {
    const practice = getPractice(userId, id);
    // O próprio pedido em andamento já avança: um clique repetido espera por ele.
    if (practice.number === number && practice.round.status !== "playing" && !practice.finished) {
      practice.advancing ||= nextRound(practice).finally(() => { practice.advancing = null; });
      await practice.advancing;
    }
    return describePractice(practice);
  }

  const getPracticeClip = async (userId, { id, attempt }) => {
    const { song, round } = getPractice(userId, id);
    return readClip(song, Math.min(attempt, lastClip(round)));
  };

  async function getRanking(userId) {
    const [rows, me] = await Promise.all([
      QuizPlayer.find({ points: { $gt: 0 } }).sort({ points: -1, games: 1, _id: 1 }).limit(RANKING_SIZE).lean(),
      QuizPlayer.findOne({ userId }).lean(),
    ]);
    const people = await Promise.all(rows.map((row) => describePerson(client, row.userId)));
    return {
      rows: rows.map(({ points, games, wins }, index) => ({ ...people[index], points, games, wins })),
      me: me?.points ? { id: userId, points: me.points, position: 1 + await QuizPlayer.countDocuments({ points: { $gt: me.points } }) } : null,
    };
  }

  return { getDaily, getDailyClip, getPracticeClip, getRanking, guessAsGuest, guessDaily, guessPractice, nextPractice, startPractice };
}

module.exports = { CLIPS, MODES, POINTS, QuizError, TOTALS, createSongQuiz };
