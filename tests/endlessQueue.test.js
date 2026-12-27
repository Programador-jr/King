const test = require("node:test");
const assert = require("node:assert/strict");
const { isSameSong, pickRelated, youtubeRadio, youtubeVideoId } = require("../handlers/relatedSongs");
const LavalinkManagerWrapper = require("../handlers/lavalinkClient");

const MIN = 60000;
let serial = 0;
const track = (title, author, duration = 3 * MIN, extra = {}) => {
  serial += 1;
  return { encoded: `e${serial}`, info: { identifier: `id${serial}`.padEnd(11, "x"), title, author, duration, sourceName: "youtube", ...extra } };
};
const song = (title, author) => ({ title, author });
const titles = (tracks) => tracks.map(({ info }) => info.title);

test("reconhece a mesma música em versões diferentes", () => {
  const numb = song("Numb", "Linkin Park");
  for (const other of [
    song("Linkin Park - Numb (Official Music Video) [4K UPGRADE]", "Linkin Park"),
    song("Linkin Park - Numb (Legendado)", "Canal de Letras"),
    song("Numb - Live in Texas", "Linkin Park - Topic"),
    song("Numb (2013 Remaster)", "Linkin Park"),
  ]) assert.ok(isSameSong(numb, other), other.title);
  assert.ok(isSameSong(song("Evidências - Ao Vivo", "Chitãozinho & Xororó"), song("Chitãozinho & Xororó - Evidências", "Sertanejo")));
});

test("não confunde músicas diferentes", () => {
  assert.equal(isSameSong(song("Numb", "Linkin Park"), song("In the End", "Linkin Park")), false);
  assert.equal(isSameSong(song("Evidências - Ao Vivo", "A"), song("Fio de Cabelo - Ao Vivo", "A")), false);
  assert.equal(isSameSong(song("Vida Loka, Parte 1", "Racionais TV"), song("Vida Loka, Parte 2", "Racionais TV")), false);
  assert.equal(isSameSong(song("Hey Part 1", "A"), song("Hey Part 2", "A")), false);
  assert.equal(isSameSong(song("Eu sou 157 - Nada Como Um Dia", "Racionais TV"), song("A Vida é Desafio - Nada Como Um Dia", "Racionais TV")), false);
  assert.equal(isSameSong(song("Live Forever", "Oasis"), song("Wonderwall", "Oasis")), false);
});

test("escolhe só músicas comuns, sem repetir nem prender no mesmo artista", () => {
  const picked = pickRelated([
    track("Numb", "Linkin Park"),
    track("In the End", "Linkin Park"),
    track("In the End (Official Video)", "Linkin Park"),
    track("Rock Mix 2024", "DJ", 5 * MIN),
    track("Melhores do Rock", "DJ", 62 * MIN),
    track("Rádio Rock", "DJ", 3 * MIN, { isStream: true }),
    track("Faint (Slowed + Reverb)", "Outro"),
    track("Faint", "Linkin Park"),
    track("Crawling", "Linkin Park"),
    track("Bring Me To Life", "Evanescence"),
    track("Kryptonite", "3 Doors Down"),
  ], { heard: [song("Numb", "Linkin Park")], count: 4 });
  assert.deepEqual(titles(picked), ["In the End", "Faint", "Bring Me To Life", "Kryptonite"]);
});

test("lê o código só de links de um vídeo", () => {
  for (const url of ["https://www.youtube.com/watch?v=Q7cQU86CDB0", "https://youtu.be/Q7cQU86CDB0?t=3", "https://music.youtube.com/watch?v=Q7cQU86CDB0&si=a", "https://youtube.com/shorts/Q7cQU86CDB0"]) {
    assert.equal(youtubeVideoId(url), "Q7cQU86CDB0");
  }
  for (const url of ["https://www.youtube.com/watch?v=Q7cQU86CDB0&list=PL1", "https://soundcloud.com/a/b", "numb"]) assert.equal(youtubeVideoId(url), null);
});

function setup({ radio, members = [{ user: { bot: false }, id: "1" }] }) {
  const bot = { id: "99", username: "King" };
  const channel = { members: new Map(members.map((member, index) => [index, member])) };
  const lavalink = new LavalinkManagerWrapper({ user: bot, channels: { cache: new Map([["voz", channel]]) } });
  const tracks = [];
  const player = {
    guildId: "g", voiceChannelId: "voz", repeatMode: "off",
    queue: {
      current: null, tracks,
      add: async (added, index) => tracks.splice(index ?? tracks.length, 0, ...[added].flat()),
      splice: async (index, amount, added) => tracks.splice(index, amount, ...(added ? [added] : [])),
    },
  };
  lavalink.getPlayer = () => player;
  lavalink.log = () => {};
  const searches = [];
  lavalink.searchTracks = async (_player, query) => { searches.push(query); return { tracks: radio() }; };
  return { lavalink, player, searches };
}
const person = { id: "1", username: "Ana" };
const songs = () => [track("Numb", "Linkin Park"), ...["A", "B", "C", "D", "E", "F", "G"].map((name) => track(`Música ${name}`, `Artista ${name}`))];

test("ligar completa a fila, e desligar tira só o que o King escolheu", async () => {
  const { lavalink, player, searches } = setup({ radio: songs });
  player.queue.current = { ...track("Numb", "Linkin Park"), requester: person };
  lavalink.rememberTrack("g", player.queue.current);
  assert.equal(await lavalink.toggleAutoplay("g"), true);
  assert.equal(player.queue.tracks.length, 5);
  assert.deepEqual(searches, [youtubeRadio(player.queue.current.info.identifier)]);

  const asked = { ...track("Pedido", "Alguém"), requester: person };
  await player.queue.add(asked, lavalink.insertionIndex(player));
  assert.equal(player.queue.tracks[0], asked);
  await lavalink.toggleAutoplay("g");
  assert.deepEqual(player.queue.tracks, [asked]);
});

test("não busca com loop, com a fila cheia ou sem ninguém ouvindo", async () => {
  const empty = setup({ radio: songs, members: [{ user: { bot: true }, id: "99" }] });
  empty.player.queue.current = { ...track("Numb", "Linkin Park"), requester: person };
  await empty.lavalink.toggleAutoplay("g");
  assert.equal(empty.searches.length, 0);

  const looping = setup({ radio: songs });
  looping.player.repeatMode = "queue";
  await looping.lavalink.toggleAutoplay("g");
  assert.equal(looping.searches.length, 0);
});

test("continua sem repetir quando a fila chega ao fim várias vezes", async () => {
  let round = 0;
  const { lavalink, player } = setup({ radio: () => { round += 1; return [...songs(), track(`Nova ${round}`, `Novo ${round}`), track(`Outra ${round}`, `Outro ${round}`)]; } });
  player.queue.current = { ...track("Numb", "Linkin Park"), requester: person };
  lavalink.rememberTrack("g", player.queue.current);
  await lavalink.setAutoplay("g", true);
  const played = ["Numb"];
  for (let index = 0; index < 20; index += 1) {
    player.queue.current = player.queue.tracks.shift();
    played.push(player.queue.current.info.title);
    lavalink.rememberTrack("g", player.queue.current);
    await lavalink.refillAutoplay(player);
  }
  assert.equal(new Set(played).size, 21);
});

test("link de um vídeo que o Lavalink recusa toca pela rádio, só a música pedida", async () => {
  const lavalink = new LavalinkManagerWrapper({ user: { id: "99" } });
  lavalink.ensureWorkingNode = async () => ({ options: {} });
  lavalink.log = () => {};
  const wanted = track("Numb", "Linkin Park", 3 * MIN, { identifier: "Q7cQU86CDB0" });
  const player = {
    search: async ({ query }) => query.includes("list=RD")
      ? { loadType: "playlist", tracks: [wanted, track("In the End", "Linkin Park")] }
      : { loadType: "error", tracks: [], exception: { message: "Something went wrong" } },
  };
  const result = await lavalink.searchTracks(player, "https://www.youtube.com/watch?v=Q7cQU86CDB0", person);
  assert.equal(result.loadType, "track");
  assert.deepEqual(result.tracks, [wanted]);
});

function searchSetup({ working = false, resolved = { url: "https://www.youtube.com/watch?v=Q7cQU86CDB0" } } = {}) {
  const lavalink = new LavalinkManagerWrapper({ user: { id: "99" } });
  lavalink.ensureWorkingNode = async () => ({ options: {} });
  lavalink.log = () => {};
  lavalink.resolveQuery = async () => resolved;
  const wanted = track("Numb", "Linkin Park", 3 * MIN, { identifier: "Q7cQU86CDB0" });
  const queries = [];
  const player = {
    search: async ({ query, source }) => {
      queries.push(source || "radio");
      if (query.includes("list=RD")) return { loadType: "playlist", tracks: [track("Outra", "X"), wanted] };
      return working ? { loadType: "search", tracks: [wanted] } : { loadType: "error", tracks: [], exception: { message: "Read timed out" } };
    },
  };
  return { lavalink, player, queries, wanted };
}

test("com a busca do Lavalink fora, a música toca pela busca de reserva, e a próxima já vai direto nela", async () => {
  const { lavalink, player, queries, wanted } = searchSetup();
  assert.deepEqual((await lavalink.searchTracks(player, "numb", person)).tracks, [wanted]);
  assert.deepEqual(queries, ["ytmsearch", "radio"]);
  await lavalink.searchTracks(player, "numb", person);
  assert.deepEqual(queries.slice(2), ["radio"]);
});

test("sem nenhuma busca, avisa sem insistir", async () => {
  const { lavalink, player, queries } = searchSetup({ resolved: null });
  await assert.rejects(lavalink.searchTracks(player, "numb", person), /fora do ar/);
  assert.deepEqual(queries, ["ytmsearch"]);
});

test("com a busca normal, a reserva não é usada", async () => {
  const { lavalink, player, queries } = searchSetup({ working: true });
  await lavalink.searchTracks(player, "numb", person);
  assert.deepEqual(queries, ["ytmsearch"]);
});
