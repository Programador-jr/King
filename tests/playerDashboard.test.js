const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { after, before, beforeEach, test } = require("node:test");
const express = require("express");
const createMusicRouter = require("../dashboard/routes/music");
const { createPlayerHub, resolvePosition } = require("../dashboard/playerStream");
const { clearVotes } = require("../handlers/skipVote");

const GUILD_ID = "123456789012345678";
let calls;
let client;
let queue;
let server;
let baseUrl;

const song = (id) => ({ id, name: `Música ${id}`, duration: 100, user: { id: "autor", username: "autor" } });

/** "dj" e "fora" têm o cargo; só "fora" não está na chamada. */
function createMember(id, guild) {
  return {
    id, guild, user: { bot: id === "bot" },
    voice: { channelId: id === "fora" ? null : "voz" },
    roles: { cache: new Map(id === "dj" || id === "fora" ? [["cargo", {}]] : []) },
    permissions: { has: () => false },
  };
}

function reset() {
  calls = [];
  const guild = { id: GUILD_ID, roles: { cache: new Map([["cargo", {}]]) }, channels: { cache: new Map() } };
  const members = new Map(["bot", "dj", "fora", "a", "b"].map((id) => [id, createMember(id, guild)]));
  guild.members = { cache: members, fetch: async () => { throw new Error("Unknown Member"); } };
  guild.channels.cache.set("voz", { members: new Map([...members].filter(([, member]) => member.voice.channelId)) });
  const track = (name) => async (...args) => { calls.push([name, ...args]); };
  queue = {
    id: GUILD_ID, songs: ["m1", "m2", "m3", "m4"].map(song), voiceChannel: { id: "voz" },
    paused: false, volume: 50, repeatMode: 0, autoplay: false,
    clock: { position: 5000, lastPosition: 5000, changedAt: 0 },
    skip: track("skip"), pause: track("pause"), move: track("move"), jump: track("jump"), setVolume: track("setVolume"),
  };
  client = {
    guilds: { cache: new Map([[GUILD_ID, guild]]) },
    settings: { get: () => ["cargo"] },
    lavalink: { lastTrackStartAt: new Map() },
    distube: { getQueue: () => queue },
  };
  clearVotes(GUILD_ID);
}

before(async () => {
  reset();
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const id = req.get("x-user");
    req.user = id ? { id } : undefined;
    req.isAuthenticated = () => Boolean(id);
    next();
  });
  const proxy = new Proxy({}, { get: (_target, key) => client[key] });
  const checkApiAuth = (req, res, next) => (req.user ? next() : res.status(401).json({ ok: false }));
  app.use(createMusicRouter({ client: proxy, websiteInfo: {}, checkAuth: checkApiAuth, checkApiAuth, resolveCallbackForRequest: () => "" }));
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api/queue/${GUILD_ID}`;
});
beforeEach(reset);
after(() => { server.close(); server.closeAllConnections(); });

async function control(user, body) {
  const response = await fetch(`${baseUrl}/control`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(user && { "x-user": user }) },
    body: JSON.stringify(body),
  });
  return { status: response.status, ...(await response.json()) };
}

test("só controla quem está na chamada e é DJ", async () => {
  const action = { action: "toggle_pause" };
  assert.equal((await control(null, action)).status, 401);
  assert.match((await control("estranho", action)).message, /não faz parte/);
  assert.match((await control("fora", action)).message, /canal de voz/);
  assert.match((await control("a", action)).message, /não é DJ/);
  assert.deepEqual(calls, []);
  assert.equal((await control("dj", action)).status, 200);
  assert.deepEqual(calls, [["pause"]]);
});

test("quem não é DJ vota para pular pelo painel", async () => {
  // Ouvintes: dj, a e b. São necessários 2 votos.
  assert.match((await control("a", { action: "skip" })).message, /1\/2/);
  assert.match((await control("a", { action: "skip" })).message, /já votou/);
  assert.deepEqual(calls, []);
  assert.match((await control("b", { action: "skip" })).message, /aprovada/);
  assert.deepEqual(calls, [["skip"]]);
});

test("reordena a fila e recusa quando ela mudou ou a posição não existe", async () => {
  assert.equal((await control("dj", { action: "move", index: 3, to: 1, key: "m4" })).status, 200);
  assert.deepEqual(calls, [["move", 3, 1]]);
  assert.equal((await control("dj", { action: "move", index: 3, to: 1, key: "m2" })).status, 409);
  for (const [index, to] of [[0, 1], [1, 0], [1, 4], [1.5, 2]]) {
    assert.equal((await control("dj", { action: "move", index, to, key: "m2" })).status, 400);
  }
  assert.equal((await control("dj", { action: "play_index", index: 1, key: "m9" })).status, 409);
  assert.equal(calls.length, 1);
});

test("o volume aceita só inteiros de 0 a 150", async () => {
  assert.equal((await control("dj", { action: "set_volume", volume: 0 })).status, 200);
  for (const volume of [-1, 151, 10.5, "abc", null, undefined]) {
    assert.equal((await control("dj", { action: "set_volume", volume })).status, 400);
  }
  assert.deepEqual(calls, [["setVolume", 0]]);
});

test("o endpoint ao vivo envia o estado e fecha a conexão com o cliente", async () => {
  const abort = new AbortController();
  const response = await fetch(`${baseUrl}/events`, { headers: { "x-user": "a" }, signal: abort.signal });
  assert.match(response.headers.get("content-type"), /text\/event-stream/);
  const { value } = await response.body.getReader().read();
  const [event, data] = Buffer.from(value).toString().split("\n");
  assert.equal(event, "event: state");
  const state = JSON.parse(data.slice(6));
  assert.equal(state.access.level, "vote");
  assert.deepEqual(state.songs.map((item) => item.key), ["m1", "m2", "m3", "m4"]);
  abort.abort();
  assert.equal((await fetch(baseUrl.replace(GUILD_ID, "1") + "/events")).status, 404);
});

test("a transmissão só envia o que mudou e para quando todos saem", () => {
  let time = 1000;
  const hub = createPlayerHub({ client, now: () => time, tickMs: 60000 });
  const res = Object.assign(new EventEmitter(), {
    writableLength: 0, sent: [], writeHead() {}, write(text) { this.sent.push(text.split("\n")[0]); },
  });
  const member = client.guilds.cache.get(GUILD_ID).members.cache.get("dj");
  assert.equal(hub.subscribe(GUILD_ID, { userId: "dj", member }, res), true);
  const advance = (ms, position = queue.clock.position + ms) => {
    time += ms;
    queue.clock = { position, lastPosition: position, changedAt: time };
    hub.notify(GUILD_ID);
    return res.sent.splice(0);
  };
  assert.deepEqual(res.sent.splice(0), ["event: state"]);
  assert.deepEqual(advance(1000), [], "o tempo passando normalmente não gera mensagem");
  assert.deepEqual(advance(1000, 60000), ["event: clock"], "um salto na música gera");
  queue.volume = 80;
  assert.deepEqual(advance(1000), ["event: state"]);
  member.voice.channelId = null;
  assert.deepEqual(advance(1000), ["event: state"], "sair da chamada muda o acesso");
  queue = null;
  time += 1000;
  hub.notify(GUILD_ID);
  assert.deepEqual(res.sent.splice(0), ["event: state"], "o fim da fila também é avisado");
  assert.equal(hub.size, 1);
  res.emit("close");
  assert.equal(hub.size, 0);
});

test("a posição fica parada enquanto a música está pausada", () => {
  const paused = resolvePosition({ position: 9000, lastPosition: 5000, changedAt: 100 }, true, null, 200);
  assert.equal(paused.position, 9000);
  assert.equal(resolvePosition({ position: 14000, lastPosition: 5000, changedAt: 100 }, true, paused.hold, 5200).position, 9000);
  // Uma medida nova, como a de um salto feito durante a pausa, passa a valer.
  assert.equal(resolvePosition({ position: 31000, lastPosition: 30000, changedAt: 6000 }, true, paused.hold, 7000).position, 30000);
  assert.equal(resolvePosition({ position: 31000, lastPosition: 30000, changedAt: 6000 }, false, paused.hold, 7000).hold, null);
});
