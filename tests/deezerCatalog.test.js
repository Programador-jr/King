const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createDeezerCatalog } = require("../handlers/deezerCatalog");

const raw = (id, extra = {}) => ({ id, title: `Música ${id} (Ao Vivo)`, title_short: `Música ${id}`, duration: 200, preview: "https://p", artist: { name: "Artista" }, album: { cover_medium: "https://capa" }, ...extra });

function setup(answer) {
  const paths = [];
  let time = 0;
  const waits = [];
  const fetch = async (url) => {
    const path = url.replace("https://api.deezer.com", "");
    paths.push(path);
    return { ok: true, status: 200, json: async () => answer(path) };
  };
  const catalog = createDeezerCatalog({ fetch, now: () => time, wait: async (ms) => { waits.push(ms); time += ms; } });
  return { catalog, paths, waits, advance: (ms) => { time += ms; } };
}

test("a coleção fica guardada, e uma falha na renovação mantém a última boa", async () => {
  let isDown = false;
  const { advance, catalog, paths } = setup(() => (isDown ? { error: { message: "limite" } } : { title: "Pagode", picture_medium: "http://sem-https", tracks: { data: [raw(1)] } }));
  const list = await catalog.getCollection("playlist", "7");
  assert.deepEqual(list, { kind: "playlist", id: 7, title: "Pagode", subtitle: "Playlist do Deezer", cover: null, tracks: [{ id: "deezer:1", title: "Música 1 (Ao Vivo)", shortTitle: "Música 1", artist: "Artista", cover: "https://capa", duration: 200, hasPreview: true }] });
  await catalog.getCollection("playlist", 7);
  await catalog.getTrack("deezer:1");
  assert.equal(paths.length, 1);
  isDown = true;
  advance(7 * 60 * 60 * 1000);
  assert.equal((await catalog.getCollection("playlist", 7)).title, "Pagode");
  await assert.rejects(catalog.getCollection("playlist", 8), /limite/);
  assert.equal(await catalog.getCollection("constructor", 7), null);
  assert.equal(await catalog.getCollection("playlist", "7/../x"), null);
});

test("as faixas do álbum usam a capa do álbum", async () => {
  const { catalog } = setup(() => ({ title: "Disco", cover_medium: "https://disco", artist: { name: "Banda" }, tracks: { data: [raw(2, { album: undefined })] } }));
  assert.equal((await catalog.getCollection("album", 3)).tracks[0].cover, "https://disco");
});

test("o início monta as prateleiras sem as playlists que saíram do ar e respeita o limite do Deezer", async () => {
  const { catalog, paths, waits } = setup((path) => {
    if (path.startsWith("/search/artist")) return { data: [{ id: 5, name: "Artista", picture_medium: "https://foto" }] };
    return path.endsWith("/1403652247") ? { error: { message: "no data" } } : { title: "Lista", tracks: { data: Array.from({ length: 12 }, (_, id) => raw(id, { artist: { name: `Artista ${id}` } })) } };
  });
  const home = await catalog.getHome();
  assert.equal(home.chart.tracks.length, 10);
  assert.equal(home.artists.length, 8);
  assert.equal(home.shelves[0].items.length, 5);
  for (let id = 100; id < 110; id += 1) await catalog.getCollection("playlist", id);
  assert.ok(paths.length > 30 && waits.length >= 1);
});

test("a busca pelo nome do artista começa pelas músicas dele, sem repetir", async () => {
  const { catalog } = setup((path) => {
    if (path.startsWith("/search/artist")) return { data: [{ id: 5, name: "Zé Neto" }] };
    if (path.startsWith("/search/album")) return { data: [] };
    return { data: path.startsWith("/artist/5/top") ? [raw(9), raw(8, { artist: { name: "Zé Neto" } })] : [raw(1), raw(9)] };
  });
  assert.deepEqual((await catalog.search("ze neto")).tracks.map(({ id }) => id), ["deezer:8", "deezer:9", "deezer:1"]);
});

test("as sugestões misturam artistas e músicas e ficam guardadas", async () => {
  const { catalog, paths } = setup((path) => ({ data: path.startsWith("/search/artist") ? [{ id: 5, name: "Numbers" }] : [raw(1)] }));
  assert.deepEqual((await catalog.suggest("Numb")).map(({ kind, title }) => [kind, title]), [["artist", "Numbers"], ["track", "Música 1 (Ao Vivo)"]]);
  await catalog.suggest("numb");
  assert.equal(paths.length, 2);
});
