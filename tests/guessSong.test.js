require("../handlers/discordCompat");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { test } = require("node:test");
const EconomyDaily = require("../databases/economyDaily");
const UserCoins = require("../databases/kingcoin");
const UsageEvent = require("../databases/usageEvent");
const LavalinkManagerWrapper = require("../handlers/lavalinkClient");
const adivinhe = require("../commands/Jogos/adivinhe");
const { STOP_BUTTON, getSongs, handleGuessInteraction, isCorrectGuess, isCorrectTrack, maskTitle, startGuessGame, themes } = require("../handlers/guessSong");

const TIMES = { hint: 30, round: 80, reveal: 5 };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Servidor falso em que toda busca acha a música pedida e o player começa na hora. */
function setup(t, { guesses = 0, search } = {}) {
  const paid = [];
  t.mock.method(EconomyDaily, "findOneAndUpdate", () => ({ lean: async () => ({ _id: 1, userId: "2", day: "2026-12-27", guesses: guesses += 1 }) }));
  t.mock.method(UserCoins, "updateOne", async ({ userId }, { $inc }) => { if ($inc.coins) paid.push([userId, $inc.coins]); });
  t.mock.method(UserCoins, "findOne", () => ({ lean: async () => null }));
  t.mock.method(UsageEvent, "create", async () => {});
  t.mock.method(console, "warn", () => {});
  const lavalink = new LavalinkManagerWrapper({ user: { id: "99" } });
  const played = [];
  const player = {
    guildId: "g", queue: { current: null, tracks: [] },
    play: async ({ clientTrack, position }) => { player.queue.current = clientTrack; played.push({ title: clientTrack.info.title, position }); },
    stopPlaying: async () => { player.queue.current = null; },
  };
  lavalink.getPlayer = () => player;
  Object.assign(lavalink, {
    ensureConnectedPlayer: async () => player, waitForVoiceSession: async () => true, waitForTrackStart: async () => {},
    searchTracks: search || (async (_player, { query }) => ({ tracks: [{ info: { title: query, author: "x", duration: 200000, uri: "https://x" } }] })),
  });
  const person = (id, bot = false) => ({ id, user: { id, bot } });
  const guild = { id: "g" };
  const voiceChannel = { id: "voz", guild, members: new Map([["2", person("2")], ["3", person("3")], ["99", person("99", true)]]) };
  const sent = [];
  const collectors = new Set();
  const textChannel = {
    send: async (payload) => {
      const record = { payload, edits: [], edit: async (next) => { record.edits.push(next); } };
      sent.push(record);
      return record;
    },
    createMessageCollector: ({ filter }) => {
      const collector = Object.assign(new EventEmitter(), { filter, stop: () => collectors.delete(collector) });
      collectors.add(collector);
      return collector;
    },
  };
  const say = (id, content) => {
    const message = { author: { id, bot: false }, content, replies: [], reply: async (payload) => { message.replies.push(payload); } };
    for (const collector of collectors) if (collector.filter(message)) collector.emit("collect", message);
    return message;
  };
  const client = { user: { id: "99" }, lavalink, settings: { get: () => ["dj"] }, channels: { cache: new Map() }, guilds: { cache: new Map() } };
  const start = (options) => startGuessGame({ client, voiceChannel, textChannel, host: { id: "2" }, theme: "rock", rounds: 1, times: TIMES, ...options });
  const text = () => sent.map(({ payload }) => `${payload.embeds[0].data.title}: ${payload.embeds[0].data.description}`);
  return { client, lavalink, paid, player, played, say, sent, start, text, voiceChannel };
}
/** O título tocado é "música artista", então a resposta certa é o começo dele na lista. */
const answerOf = (title) => getSongs("todos").find((song) => title === `${song.title} ${song.artist}`).title;

test("aceita acento, pontuação e erro pequeno, mas não outra música", () => {
  const right = (guess, title, artist = "Alguém") => assert.ok(isCorrectGuess(guess, { title, artist }), guess);
  right("evidencias", "Evidências");
  right("bohemian rapsody", "Bohemian Rhapsody");
  right("sweet child o mine", "Sweet Child O' Mine");
  right("Numb Linkin Park", "Numb", "Linkin Park");
  assert.equal(isCorrectGuess("Hello", { title: "Halo", artist: "Beyoncé" }), false);
  assert.equal(isCorrectGuess("Linkin Park", { title: "Numb", artist: "Linkin Park" }), false);
  assert.equal(isCorrectGuess("", { title: "Numb", artist: "Linkin Park" }), false);
  assert.equal(maskTitle("Só os Loucos Sabem"), "S_ o_ L_____ S____");
});

test("cover de outro artista não serve", () => {
  const found = (author, title, song) => isCorrectTrack({ info: { author, title } }, song);
  assert.ok(found("AC/DC", "Back In Black", { title: "Back in Black", artist: "AC/DC" }));
  assert.ok(found("a-ha", "Take on Me", { title: "Take On Me", artist: "a-ha" }));
  assert.ok(found("ClassicoVEVO", "Chitãozinho & Xororó - Evidências", { title: "Evidências", artist: "Chitãozinho & Xororó" }));
  assert.equal(found("The Harmony Group", "Balada Boa", { title: "Balada Boa", artist: "Gusttavo Lima" }), false);
  assert.equal(found("The Harmony Group", "Africa", { title: "Africa", artist: "The Police" }), false);
});

test("a lista não tem músicas repetidas nem sem artista", () => {
  const songs = getSongs("todos");
  assert.ok(songs.every(({ title, artist }) => title && artist));
  assert.equal(new Set(songs.map(({ title }) => title)).size, songs.length);
  assert.equal(getSongs("rock").length, themes.rock.songs.length);
});

test("o primeiro acerto de quem está ouvindo ganha, e a resposta fica escondida durante o jogo", async (t) => {
  const context = setup(t);
  const game = context.start();
  await wait(10);
  assert.equal(context.lavalink.getQueue("g"), null);
  await assert.rejects(context.lavalink.play({ guildId: "g" }, "outra"), /partida/);
  assert.equal(context.start(), null);
  const answer = answerOf(context.played[0].title);
  assert.equal(context.played[0].position, 60000);
  assert.ok(!context.text().join().includes(answer));
  const outsider = context.say("7", answer);
  assert.equal(outsider.replies.length, 1);
  context.say("3", "errado demais");
  context.say("3", answer);
  context.say("2", answer);
  await game.done;
  assert.deepEqual(context.paid, [["3", 50]]);
  assert.match(context.text().at(-1), /Fim da partida: 1\. <@3>: 1 acerto/);
  assert.equal(context.lavalink.guessGames.size, 0);
  assert.equal(context.player.queue.current, null);
});

test("depois da dica vale menos, e passado o limite do dia não paga", async (t) => {
  const late = setup(t);
  const game = late.start();
  await wait(50);
  assert.match(late.sent[0].edits[0].embeds[0].data.description, /Dica/);
  late.say("2", answerOf(late.played[0].title));
  await game.done;
  assert.deepEqual(late.paid, [["2", 25]]);

  const capped = setup(t, { guesses: 20 });
  const second = capped.start();
  await wait(10);
  capped.say("2", answerOf(capped.played[0].title));
  await second.done;
  assert.deepEqual(capped.paid, []);
  assert.match(capped.text()[1], /máximo de hoje/);
});

test("sem acerto mostra a resposta, e as rodadas não repetem música", async (t) => {
  const context = setup(t);
  await context.start({ rounds: 3 }).done;
  assert.equal(new Set(context.played.map(({ title }) => title)).size, 3);
  assert.equal(context.text().filter((line) => line.startsWith("Ninguém acertou")).length, 3);
});

test("música errada na busca é pulada, e sem nenhuma a partida avisa", async (t) => {
  let searches = 0;
  const context = setup(t, { search: async () => { searches += 1; return { tracks: [{ info: { title: "Nada a ver", author: "x", duration: 200000 } }] }; } });
  await context.start().done;
  assert.equal(context.played.length, 0);
  assert.equal(searches, 4);
  assert.match(context.text()[0], /A partida não começou/);
});

test("só quem começou ou um DJ encerra", async (t) => {
  const context = setup(t);
  const game = context.start({ rounds: 5 });
  await wait(10);
  const press = async (id) => {
    const replies = [];
    const member = { id, guild: { roles: { cache: new Map([["dj", {}]]) } }, roles: { cache: new Map() }, permissions: { has: () => false }, voice: {} };
    await handleGuessInteraction(context.client, { isButton: () => true, customId: STOP_BUTTON, guildId: "g", member, reply: async (payload) => { replies.push(payload.content); }, deferUpdate: async () => {} });
    return replies;
  };
  assert.match((await press("3"))[0], /Só quem começou/);
  assert.deepEqual(await press("2"), []);
  await game.done;
  assert.equal(context.played.length, 1);
  assert.match((await press("2"))[0], /já terminou/);
});

test("o comando não começa com música tocando nem sem canal de voz", async (t) => {
  const { client, lavalink, player, voiceChannel } = setup(t);
  const channel = { permissionsFor: () => ({ has: () => true }) };
  client.channels.cache.set("c", channel);
  const replies = [];
  const message = (voice) => ({ channelId: "c", author: { id: "2" }, member: { voice: { channel: voice }, guild: { id: "g", members: { me: { voice: {} } } } }, reply: async (payload) => { replies.push(payload.embeds[0].data.description); } });
  await adivinhe.run(client, message(null), []);
  player.queue.current = { info: { title: "x" } };
  await adivinhe.run(client, message({ ...voiceChannel, ...channel }), ["rock", "3"]);
  assert.match(replies[0], /canal de voz/);
  assert.match(replies[1], /música tocando/);
  assert.equal(lavalink.guessGames.size, 0);
});
