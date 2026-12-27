const assert = require("node:assert/strict");
const { test, beforeEach } = require("node:test");
const { check_if_dj } = require("../handlers/functions");
const LavalinkManagerWrapper = require("../handlers/lavalinkClient");
const { clearVotes, registerVote, requestSkip, votesNeeded } = require("../handlers/skipVote");

const collection = (items) => new Map(items.map((item) => [item.id, item]));

/** Servidor com cargo de DJ e um canal de voz com os membros informados. */
function setup(ids, { djRoles = ["dj"], songs = 2 } = {}) {
  const members = {};
  const guild = { id: "g", roles: { cache: new Map([["dj", {}]]) }, channels: { cache: new Map() } };
  for (const id of ids) {
    members[id] = {
      id, guild, user: { bot: id === "bot" },
      roles: { cache: new Map(id === "dj" ? [["dj", {}]] : []) },
      permissions: { has: () => false },
    };
  }
  guild.channels.cache.set("voz", { members: collection(Object.values(members)) });
  const client = { settings: { get: () => djRoles }, lavalink: { lastTrackStartAt: new Map([["g", 1]]) } };
  const queue = {
    id: "g", voiceChannel: { id: "voz" },
    songs: Array.from({ length: songs }, (_, index) => ({ id: `m${index}`, user: { id: "autor" } })),
  };
  const skip = (id) => requestSkip({ client, member: members[id], queue });
  return { client, guild, members, queue, skip };
}

beforeEach(() => clearVotes("g"));

test("a votação exige mais da metade dos ouvintes", () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(votesNeeded), [1, 2, 2, 3, 3]);
});

test("DJ e quem pediu a música pulam sem votação", () => {
  const { skip } = setup(["bot", "dj", "autor", "a", "b"]);
  assert.equal(skip("dj").status, "allowed");
  assert.equal(skip("autor").status, "allowed");
});

test("sem cargo de DJ configurado todos pulam direto", () => {
  assert.equal(setup(["bot", "a", "b"], { djRoles: [] }).skip("a").status, "allowed");
});

test("quem não é DJ vota, voto repetido não conta e a maioria pula", () => {
  const { skip } = setup(["bot", "a", "b", "c"]);
  assert.deepEqual(skip("a"), { status: "voted", passed: false, repeated: false, votes: 1, needed: 2 });
  assert.equal(skip("a").status, "repeated");
  assert.equal(skip("b").status, "passed");
});

test("a votação recomeça quando a faixa muda, mesmo que seja a mesma música", () => {
  const { client, skip } = setup(["bot", "a", "b", "c"]);
  skip("a");
  client.lavalink.lastTrackStartAt.set("g", 2);
  assert.equal(skip("b").votes, 1);
});

test("voto de quem saiu do canal deixa de contar", () => {
  const base = { guildId: "g", trackKey: "x" };
  registerVote({ ...base, userId: "a", listenerIds: ["a", "b", "c"] });
  assert.equal(registerVote({ ...base, userId: "b", listenerIds: ["b", "c", "d"] }).passed, false);
});

test("quem está fora do canal não vota e sem música não há votação", () => {
  const { guild, members, skip } = setup(["bot", "a", "b"]);
  guild.channels.cache.get("voz").members.delete(members.a.id);
  assert.equal(skip("a").status, "other-channel");
  assert.equal(setup(["bot", "a"], { songs: 0 }).skip("a").status, "no-next");
});

test("a última música da fila também pode ser pulada", () => {
  assert.equal(setup(["bot", "autor", "a"], { songs: 1 }).skip("autor").status, "allowed");
});

test("quem está sozinho com o bot controla tudo, e a segunda pessoa traz as regras de DJ de volta", () => {
  const { client, guild, members, queue } = setup(["bot", "a", "b"]);
  const voice = guild.channels.cache.get("voz");
  voice.id = "voz";
  guild.members = { me: { voice: { channelId: "voz" } } };
  members.a.voice = { channel: voice };
  assert.ok(check_if_dj(client, members.a, queue.songs[0]));
  voice.members.delete("b");
  assert.equal(check_if_dj(client, members.a, queue.songs[0]), false);
  guild.members.me.voice.channelId = "outro";
  assert.ok(check_if_dj(client, members.a, queue.songs[0]));
});

test("pular sem próxima música encerra a atual sem erro", async () => {
  const lavalink = new LavalinkManagerWrapper({ user: { id: "99" } });
  const calls = [];
  lavalink.getPlayer = () => ({ skip: async (...args) => { calls.push(args); } });
  await lavalink.skip("g");
  assert.deepEqual(calls, [[0, false]]);
});
