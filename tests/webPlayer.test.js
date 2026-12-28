const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createWebPlayer, MAX_SEARCHES_PER_MINUTE } = require("../dashboard/webPlayer");
const { serializeTrack } = require("../handlers/playlistStore");

const track = (id, title = `Música ${id}`, extra = {}) => ({ encoded: `e-${id}`, info: { identifier: id, title, author: `Artista ${id}`, duration: 200000, artworkUrl: "https://capa/1", sourceName: "youtube", ...extra } });

function setup({ queue = null, inVoice = true, djRoles = [], lavalinkPlayer = null, onWait = () => {}, albums = { find: async () => [] }, results = [track("aaaaaaaaaaa"), track("bbbbbbbbbbb")] } = {}) {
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
      getQueue: () => queue, getPlayer: () => lavalinkPlayer || (queue ? {} : null),
      addSavedTracks: async (player, saved) => { player.queue.tracks.push(...saved); },
      searchWithoutPlayer: async (query) => { searches.push(query); return { tracks: query.includes("list=RD") ? [...results, track("ccccccccccc", "Rock Mix 2024")] : results }; },
      playSavedTracks: async (voice, saved, options) => { if (lavalinkPlayer) [lavalinkPlayer.queue.current] = saved; played.push({ ids: saved.map(({ identifier }) => identifier), ...(saved[0].title.startsWith("Boate") && { titles: saved.map(({ title }) => title) }), skip: options.skip, text: options.textChannel?.id }); },
    },
  };
  const lists = new Map([["user:5:Minha", { name: "Minha", tracks: [{ _id: "t1", ...serializeTrack(track("aaaaaaaaaaa")) }] }]]);
  const store = {
    get: async (owner, name) => lists.get(`${owner.type}:${owner.id}:${name}`),
    addTracks: async (owner, name, tracks) => { const playlist = lists.get(`${owner.type}:${owner.id}:${name}`); playlist.tracks.push(...tracks.map(serializeTrack)); return { playlist }; },
    removeTrack: async (owner, name, position) => { lists.get(`${owner.type}:${owner.id}:${name}`).tracks.splice(position - 1, 1); },
    list: async (owner) => [{ name: `de ${owner.type}`, total: 1, cover: "https://capa/1" }],
  };
  const song = (id, title, artist, duration) => ({ id: `deezer:${id}`, title, shortTitle: title.replace(/ \(.*/, ""), artist, cover: "https://deezer/capa", duration });
  const list = [song(2, "um", "Grupo", 200), song(3, "dois", "Grupo", 200), song(4, "tres", "Grupo", 200)];
  const catalog = {
    getTrack: async (id) => [song(1, "Boate Azul (Ao Vivo)", "Bruno & Marrone", 346), ...list].find((item) => item.id === id),
    getCollection: async (_kind, id) => (id === "9" ? { title: "Pagode", tracks: list } : null),
    search: async (query) => { if (query === "falha") throw new Error("fora do ar"); return { tracks: query === "nada" ? [] : list, artists: [], albums: [] }; },
  };
  const waits = [];
  let time = 0;
  const player = createWebPlayer({ client, store, catalog, albumTracks: albums, now: () => time, wait: async (ms) => { waits.push(ms); onWait(waits.length); } });
  return { advance: (ms) => { time += ms; }, lists, played, player, searches, waits };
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

test("a busca usa o Deezer e cai para o YouTube quando ele falha, não acha ou recebe um link", async () => {
  const { player, searches } = setup();
  assert.equal((await player.searchCatalog("pagode")).source, "deezer");
  assert.equal(searches.length, 0);
  for (const query of ["falha", "nada", "https://youtu.be/aaaaaaaaaaa"]) assert.equal((await player.searchCatalog(query)).source, "youtube");
  assert.equal(searches.length, 3);
});

test("a faixa do Deezer toca a gravação certa do YouTube, com o nome e a capa do Deezer", async () => {
  const results = [track("errada00000", "Boate Azul", { author: "Outra pessoa" }), track("longa000000", "Boate Azul", { author: "Bruno e Marrone", duration: 900000 }), track("certa000000", "Bruno e Marrone - Boate Azul (Ao Vivo)", { duration: 346000 })];
  const { player, played } = setup({ results });
  await player.play("5", { id: "deezer:1" });
  assert.deepEqual(played[0].ids, ["certa000000"]);
  assert.deepEqual(played[0].titles, ["Boate Azul (Ao Vivo)"]);
  await assert.rejects(setup().player.play("5", { id: "deezer:1" }), /Não encontrei "Boate Azul/);
});

test("a playlist do Deezer toca a primeira e completa a fila aos poucos", async () => {
  const lavalinkPlayer = { queue: { current: null, tracks: [] } };
  const { player, waits } = setup({ lavalinkPlayer, results: ["um", "dois", "tres"].map((name) => track(name.padEnd(11, "0"), name, { author: "Grupo" })) });
  assert.match(await player.play("5", { collection: { kind: "playlist", id: "9" } }), /^Tocando: Pagode\./);
  await new Promise(setImmediate);
  assert.equal(waits.length, 2);
  assert.deepEqual(lavalinkPlayer.queue.tracks.map(({ encoded }) => encoded), ["e-dois0000000", "e-tres0000000"]);
});

test("a playlist do Deezer para de entrar quando a fila é limpa ou o King sai", async () => {
  const names = ["um", "dois", "tres"];
  const results = names.map((name) => track(name.padEnd(11, "0"), name, { author: "Grupo" }));
  const lavalinkPlayer = { queue: { current: null, tracks: [] } };
  const cleared = setup({ lavalinkPlayer, results, onWait: (count) => { if (count === 2) lavalinkPlayer.queue.tracks = []; } });
  await cleared.player.play("5", { collection: { kind: "playlist", id: "9" } });
  await new Promise(setImmediate);
  assert.deepEqual(lavalinkPlayer.queue.tracks, []);
  await assert.rejects(cleared.player.play("5", { collection: { kind: "playlist", id: "404" } }), /lista do Deezer/);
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
  assert.deepEqual(played, [{ ids: ["aaaaaaaaaaa"], skip: false, text: "v" }]);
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

test("no navegador só tocam faixas de álbum, que mostram a capa em vez do clipe", async () => {
  const results = [track("clipe000000", "Bruno e Marrone - Boate Azul (Clipe Oficial)", { author: "Bruno e Marrone", duration: 90000 }), track("album111111", "Boate Azul", { duration: 90000, artworkUrl: "https://yt3.googleusercontent.com/capa" })];
  const asked = [];
  const { player, searches } = setup({ results, albums: { find: async (song) => { asked.push(song); return song.title.includes("Boate") ? ["album000000"] : []; } } });
  assert.deepEqual(await player.getVideos("deezer:1"), ["album000000"]);
  await player.getVideos("deezer:1");
  assert.equal(asked.length, 1);
  assert.equal(searches.length, 0);
  await player.search("boate");
  assert.deepEqual(await player.getVideos("album111111"), ["album111111"]);
  assert.deepEqual(await player.getVideos("clipe000000"), ["album000000"]);
  assert.equal(asked.length, 2);
  await assert.rejects(player.getVideos("deezer:2"), /"um" só toca no canal de voz/);
  assert.deepEqual(await player.getRelated("x"), []);
});

test("sem o YouTube Music, a busca do Lavalink ainda serve, e uma falha não vira 'só no canal de voz'", async () => {
  const albums = { find: async () => { throw new Error("fora do ar"); } };
  const art = track("album000000", "Boate Azul (Ao Vivo)", { author: "Bruno e Marrone", duration: 346000, artworkUrl: "https://lh3.googleusercontent.com/capa" });
  assert.deepEqual(await setup({ albums, results: [art] }).player.getVideos("deezer:1"), ["album000000"]);
  const clip = track("clipe000000", "Boate Azul", { author: "Bruno e Marrone", duration: 346000 });
  await assert.rejects(setup({ albums, results: [clip] }).player.getVideos("deezer:1"), /não respondeu agora/);
});
