const assert = require("node:assert/strict");
const { test } = require("node:test");
const LavalinkManagerWrapper = require("../handlers/lavalinkClient");
const { parsePlaylistArgs } = require("../handlers/playlistArgs");
const { MAX_PLAYLISTS, MAX_TRACKS, PlaylistError, createPlaylistStore } = require("../handlers/playlistStore");

/** Modelo em memória com as operações que o store usa. */
function createModel() {
  const docs = [];
  let nextId = 1;
  const matches = (doc, filter) => ["ownerType", "ownerId", "nameKey", "_id"].every((key) => !(key in filter) || doc[key] === filter[key]);
  return {
    docs,
    findOne: async (filter) => structuredClone(docs.find((doc) => matches(doc, filter)) || null),
    countDocuments: async (filter) => docs.filter((doc) => matches(doc, filter)).length,
    create: async (doc) => {
      if (docs.some((item) => matches(item, { ownerType: doc.ownerType, ownerId: doc.ownerId, nameKey: doc.nameKey }))) {
        throw Object.assign(new Error("duplicate"), { code: 11000 });
      }
      docs.push({ _id: nextId++, ...doc });
      return docs.at(-1);
    },
    updateOne: async (filter, update) => {
      const doc = docs.find((item) => item._id === filter._id);
      const limitKey = Object.keys(filter).find((key) => key.startsWith("tracks."));
      if (limitKey && doc.tracks[Number(limitKey.split(".")[1])]) return { modifiedCount: 0 };
      if (update.$push) doc.tracks.push(...update.$push.tracks.$each.map((track) => ({ _id: nextId++, ...track })));
      if (update.$pull) doc.tracks = doc.tracks.filter((track) => track._id !== update.$pull.tracks._id);
      return { modifiedCount: 1 };
    },
    deleteOne: async (filter) => { docs.splice(docs.findIndex((doc) => doc._id === filter._id), 1); },
  };
}

const user = { type: "user", id: "u1" };
const guild = { type: "guild", id: "g1" };
const track = (title) => ({ encoded: `enc-${title}`, info: { title, uri: `https://x/${title}`, duration: 1000 } });
const tracks = (amount) => Array.from({ length: amount }, (_, index) => track(`t${index}`));

test("cria, adiciona, remove uma música e apaga a playlist", async () => {
  const model = createModel();
  const store = createPlaylistStore(model);
  await store.create(user, "Rock  Antigo", "u1");
  await store.addTracks(user, "rock antigo", [track("a"), track("b")]);
  const { track: removed } = await store.removeTrack(user, "ROCK ANTIGO", 1);
  assert.equal(removed.title, "a");
  assert.deepEqual((await store.get(user, "rock antigo")).tracks.map((item) => item.title), ["b"]);
  await store.remove(user, "rock antigo");
  assert.equal(model.docs.length, 0);
});

test("playlists de usuário e de servidor não se misturam", async () => {
  const store = createPlaylistStore(createModel());
  await store.create(guild, "festa", "u1");
  await assert.rejects(store.get(user, "festa"), PlaylistError);
  assert.equal((await store.findFirst([user, guild], "festa")).ownerType, "guild");
  await store.create(user, "festa", "u1");
  assert.equal((await store.findFirst([user, guild], "festa")).ownerType, "user");
});

test("recusa nome repetido, vazio ou longo e respeita o limite de playlists", async () => {
  const store = createPlaylistStore(createModel());
  await store.create(user, "p0", "u1");
  await assert.rejects(store.create(user, "P0", "u1"), /Já existe/);
  await assert.rejects(store.create(user, " ` ", "u1"), PlaylistError);
  await assert.rejects(store.create(user, "x".repeat(41), "u1"), PlaylistError);
  for (let index = 1; index < MAX_PLAYLISTS; index += 1) await store.create(user, `p${index}`, "u1");
  await assert.rejects(store.create(user, "mais uma", "u1"), /limite/);
});

test("corta o excesso no limite de músicas e depois recusa", async () => {
  const store = createPlaylistStore(createModel());
  await store.create(user, "p", "u1");
  await store.addTracks(user, "p", tracks(MAX_TRACKS - 1));
  const result = await store.addTracks(user, "p", tracks(3));
  assert.deepEqual([result.added.length, result.ignored, result.total], [1, 2, MAX_TRACKS]);
  await assert.rejects(store.addTracks(user, "p", tracks(1)), /limite/);
});

test("lê o comando de prefixo", () => {
  const parse = (text) => parsePlaylistArgs(text.split(" "));
  assert.deepEqual(parse("add meu rock | link --servidor"), { action: "adicionar", scope: "servidor", name: "meu rock", query: "link", position: null });
  assert.equal(parse("remover meu rock | 3").position, 3);
  assert.equal(parse("remover meu rock").position, null);
  assert.ok(Number.isNaN(parse("remover meu rock | abc").position));
  assert.equal(parse("xyz").action, null);
});

test("posição inválida não apaga a playlist", async () => {
  const model = createModel();
  const store = createPlaylistStore(model);
  await store.create(user, "p", "u1");
  for (const position of [NaN, 0, -1, 5]) await assert.rejects(store.removeTrack(user, "p", position), PlaylistError);
  assert.equal(model.docs.length, 1);
});

test("faixas salvas voltam ao Lavalink sem busca, e as inválidas ficam de fora", async () => {
  const wrapper = new LavalinkManagerWrapper({ user: { id: "bot", username: "King" } });
  wrapper.log = () => {};
  wrapper.manager = { utils: { buildTrack: (data, requester) => {
    if (!data.encoded) throw new RangeError("sem encoded");
    return { ...data, requester };
  } } };
  const queued = [];
  const player = { guildId: "g", queue: { current: {}, tracks: [], add: async (items) => queued.push(...items) }, playing: true };
  wrapper.ensureConnectedPlayer = async () => player;
  wrapper.waitForVoiceSession = async () => true;
  wrapper.syncCachedVoiceToPlayer = async () => {};
  wrapper.searchTracks = async () => { throw new Error("não deveria buscar"); };
  await wrapper.playSavedTracks({ id: "voz" }, [{ encoded: "e1", title: "A" }, { title: "sem encoded" }], { member: { user: { id: "u1", username: "x" } } });
  assert.deepEqual(queued.map((item) => item.info.title), ["A"]);
});

test("findTracks devolve uma faixa para texto e todas para playlist", async () => {
  const wrapper = new LavalinkManagerWrapper({ user: { id: "bot", username: "King" } });
  wrapper.ensureWorkingNode = async () => ({});
  wrapper.searchTracks = async (_player, query) => ({ loadType: query, tracks: [1, 2, 3] });
  assert.equal((await wrapper.findTracks("search")).length, 1);
  assert.equal((await wrapper.findTracks("playlist")).length, 3);
});
