const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createWebPlayer, MAX_SEARCHES_PER_MINUTE } = require("../dashboard/webPlayer");
const { serializeTrack } = require("../handlers/playlistStore");

const track = (id, title = `Música ${id}`, extra = {}) => ({ encoded: `e-${id}`, info: { identifier: id, title, author: `Artista ${id}`, duration: 200000, artworkUrl: "https://capa/1", sourceName: "youtube", ...extra } });

function setup({ queue = null, inVoice = true, djRoles = [], results = [track("aaaaaaaaaaa"), track("bbbbbbbbbbb")] } = {}) {
  const searches = [];
  const played = [];
  const member = { id: "5", user: { bot: false }, voice: { channelId: "v" }, roles: { cache: new Map() }, permissions: { has: () => false } };
  const listeners = [["5", member], ["6", { id: "6", user: { bot: false } }]];
  const channel = { id: "v", name: "Geral", members: new Map(listeners), permissionsFor: () => ({ has: () => true }) };
  const guild = { id: "10", name: "Reino", members: { me: { voice: { channelId: "v", channel } } }, roles: { cache: new Map([["dj", {}]]) }, voiceStates: { cache: new Map(inVoice ? [["5", { channelId: "v", member, channel }]] : []) } };
  Object.assign(member, { guild });
  member.voice.channel = channel;
  const client = {
    user: { id: "99" }, guilds: { cache: new Map([["10", guild]]) }, settings: { get: () => djRoles },
    lavalink: {
      getQueue: () => queue, getPlayer: () => (queue ? {} : null),
      searchWithoutPlayer: async (query) => { searches.push(query); return { tracks: query.includes("list=RD") ? [...results, track("ccccccccccc", "Rock Mix 2024")] : results }; },
      playSavedTracks: async (voice, saved, options) => { played.push({ ids: saved.map(({ identifier }) => identifier), skip: options.skip, text: options.textChannel?.id }); },
    },
  };
  const lists = new Map([["user:5:Minha", { name: "Minha", tracks: [{ _id: "t1", ...serializeTrack(track("aaaaaaaaaaa")) }] }]]);
  const store = {
    get: async (owner, name) => lists.get(`${owner.type}:${owner.id}:${name}`),
    addTracks: async (owner, name, tracks) => { const playlist = lists.get(`${owner.type}:${owner.id}:${name}`); playlist.tracks.push(...tracks.map(serializeTrack)); return { playlist }; },
    removeTrack: async (owner, name, position) => { lists.get(`${owner.type}:${owner.id}:${name}`).tracks.splice(position - 1, 1); },
    list: async (owner) => [{ name: `de ${owner.type}`, total: 1, cover: "https://capa/1" }],
  };
  let time = 0;
  const player = createWebPlayer({ client, store, now: () => time, random: () => 0 });
  return { advance: (ms) => { time += ms; }, lists, played, player, searches };
}
const playing = { songs: [{ id: "x", user: { id: "outra" } }], voiceChannel: { id: "v" } };

test("a busca repetida usa o resultado guardado, sem entregar o código interno da faixa", async () => {
  const { advance, player, searches } = setup();
  const [first] = await player.search(" Numb ");
  assert.deepEqual(first, { id: "aaaaaaaaaaa", title: "Música aaaaaaaaaaa", artist: "Artista aaaaaaaaaaa", cover: "https://capa/1", duration: 200, isStream: false });
  await player.search("numb");
  assert.equal(searches.length, 1);
  advance(11 * 60 * 1000);
  await player.search("numb");
  assert.equal(searches.length, 2);
  assert.deepEqual(await player.search("  "), []);
});

test("há um limite de buscas do site inteiro por minuto", async () => {
  const { advance, player } = setup();
  for (let index = 0; index < MAX_SEARCHES_PER_MINUTE; index += 1) await player.search(`música ${index}`);
  await assert.rejects(player.search("mais uma"), /Muita gente buscando/);
  advance(61 * 1000);
  await player.search("mais uma");
});

test("a mistura de um estilo junta relacionadas e deixa coletâneas de fora", async () => {
  const { player } = setup();
  assert.deepEqual((await player.getMix("rock")).map(({ id }) => id), ["aaaaaaaaaaa", "bbbbbbbbbbb"]);
  await assert.rejects(player.getMix("constructor"), /não existe/);
});

test("sem canal de voz não toca, e parado começa pelo chat do canal", async () => {
  await assert.rejects(setup({ inVoice: false }).player.play("5", { id: "aaaaaaaaaaa" }), /Entre em um canal de voz/);
  const { played, player } = setup();
  await player.search("numb");
  assert.match(await player.play("5", { id: "bbbbbbbbbbb", now: true }), /^Tocando: /);
  assert.deepEqual(played, [{ ids: ["bbbbbbbbbbb"], skip: false, text: "v" }]);
});

test("com DJ configurado, quem não é DJ só coloca na fila", async () => {
  const { played, player } = setup({ queue: playing, djRoles: ["dj"] });
  await player.search("numb");
  await assert.rejects(player.play("5", { id: "aaaaaaaaaaa", now: true }), /Só DJs/);
  assert.match(await player.play("5", { id: "aaaaaaaaaaa" }), /^Na fila: /);
  assert.deepEqual(played, [{ ids: ["aaaaaaaaaaa"], skip: false, text: undefined }]);
  const free = setup({ queue: playing });
  await free.player.search("numb");
  await free.player.play("5", { id: "aaaaaaaaaaa", now: true });
  assert.equal(free.played[0].skip, true);
});

test("música fora do cache é buscada pelo código, e código estranho é recusado", async () => {
  const { player, played, searches } = setup();
  await player.play("5", { id: "aaaaaaaaaaa" });
  assert.deepEqual(searches, ["https://www.youtube.com/watch?v=aaaaaaaaaaa"]);
  assert.equal(played.length, 1);
  await assert.rejects(player.play("5", { id: "a b<script>" }), /inválida/);
});

test("playlists: toca, salva e remove só da própria pessoa", async () => {
  const { lists, played, player } = setup();
  await player.play("5", { playlist: { scope: "usuario", name: "Minha" }, now: true });
  assert.deepEqual(played[0].ids, ["aaaaaaaaaaa"]);
  await player.search("numb");
  await player.editPlaylist("5", { action: "add", name: "Minha", id: "bbbbbbbbbbb" });
  assert.equal(lists.get("user:5:Minha").tracks[1].title, "Música bbbbbbbbbbb");
  await player.editPlaylist("5", { action: "remove", name: "Minha", entry: "t1" });
  assert.deepEqual(lists.get("user:5:Minha").tracks.map(({ identifier }) => identifier), ["bbbbbbbbbbb"]);
  await assert.rejects(player.editPlaylist("5", { action: "remove", name: "Minha", entry: "t1" }), /já saiu/);
  await assert.rejects(player.editPlaylist("5", { action: "apagar tudo" }), /Ação inválida/);
  assert.deepEqual((await player.listPlaylists("5")).map(({ scope }) => scope), ["usuario", "servidor"]);
});
