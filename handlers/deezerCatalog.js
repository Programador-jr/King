/** Catálogo do Deezer para o King Player: paradas, playlists, álbuns, artistas e busca. O King toca cada faixa pelo Lavalink. */
const API = "https://api.deezer.com";
const TIMEOUT_MS = 8000;
const COLLECTION_CACHE_MS = 6 * 60 * 60 * 1000;
const SEARCH_CACHE_MS = 30 * 60 * 1000;
const MAX_CACHED = 400;
const MAX_KNOWN_TRACKS = 6000;
/** O Deezer aceita 50 pedidos a cada 5 segundos. O quiz usa a outra parte. */
const WINDOW_MS = 5000;
const MAX_REQUESTS = 30;
const MAX_TRACKS = 100;
const CHART_TRACKS = 10;
const HOME_ARTISTS = 8;
const CHART_ID = 1111141961;
const KINDS = new Set(["playlist", "album", "artist"]);

/** Playlists feitas pelos editores do Deezer Brasil. As que saírem do ar somem da tela. */
const SHELVES = [
  { title: "Em alta no Brasil", ids: [691969187, 1403652247, 1250202481, 1592591647, 948759923, 9743264302] },
  { title: "Estilos", ids: [5207214368, 1183242961, 1335664985, 5656652602, 6880421184, 9268293682, 556502217, 2532050928] },
  { title: "Para cada momento", ids: [9485536122, 9182735442, 7399204504, 861509483, 1226959711, 7178092504] },
];

const toKey = (value) => String(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const httpsOrNull = (url) => (/^https:\/\//.test(url || "") ? url : null);

function presentTrack(track, album = track.album) {
  return {
    id: `deezer:${track.id}`,
    title: track.title,
    shortTitle: track.title_short || track.title,
    artist: track.artist?.name || "",
    cover: httpsOrNull(album?.cover_medium),
    duration: track.duration || 0,
    hasPreview: Boolean(track.preview),
  };
}
const presentArtist = (artist) => ({ kind: "artist", id: artist.id, title: artist.name, cover: httpsOrNull(artist.picture_medium) });
const presentAlbum = (album) => ({ kind: "album", id: album.id, title: album.title, subtitle: album.artist?.name || "", cover: httpsOrNull(album.cover_medium) });

function createDeezerCatalog({ fetch = globalThis.fetch, now = Date.now, wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); }) } = {}) {
  const cache = new Map();
  const known = new Map();
  let requests = [];

  const request = async (path) => {
    for (;;) {
      requests = requests.filter((at) => now() - at < WINDOW_MS);
      if (requests.length < MAX_REQUESTS) break;
      await wait(Math.max(50, WINDOW_MS - (now() - requests[0])));
    }
    requests.push(now());
    const response = await fetch(`${API}${path}`, { headers: { "accept-language": "pt-BR" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const data = await response.json();
    // O Deezer responde 200 também quando recusa o pedido.
    if (!response.ok || data.error) throw new Error(`Deezer recusou ${path}: ${data.error?.message || response.status}`);
    return data;
  };

  /** Se o Deezer falhar na renovação, vale a última resposta boa. */
  const cached = (key, duration, run) => {
    const saved = cache.get(key);
    if (saved && now() - saved.at < duration) return saved.result;
    const result = run().catch((error) => {
      if (!saved) { cache.delete(key); throw error; }
      cache.set(key, { at: now() - duration + 60 * 1000, result: saved.result });
      return saved.result;
    });
    cache.delete(key);
    cache.set(key, { at: now(), result });
    if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value);
    return result;
  };

  const keep = (tracks) => tracks.map((track) => {
    known.delete(track.id);
    known.set(track.id, track);
    if (known.size > MAX_KNOWN_TRACKS) known.delete(known.keys().next().value);
    return track;
  });

  const loaders = {
    playlist: async (id) => {
      const data = await request(`/playlist/${id}`);
      return { title: data.title, subtitle: "Playlist do Deezer", cover: httpsOrNull(data.picture_medium), items: data.tracks?.data || [] };
    },
    album: async (id) => {
      const data = await request(`/album/${id}`);
      return { title: data.title, subtitle: data.artist?.name || "", cover: httpsOrNull(data.cover_medium), items: data.tracks?.data || [], album: data };
    },
    artist: async (id) => {
      const [data, top] = await Promise.all([request(`/artist/${id}`), request(`/artist/${id}/top?limit=30`)]);
      return { title: data.name, subtitle: "Mais ouvidas", cover: httpsOrNull(data.picture_medium), items: top.data || [] };
    },
  };

  /** Playlist, álbum ou as mais ouvidas de um artista. Devolve null para um código que não existe. */
  const getCollection = async (kind, id) => {
    if (!KINDS.has(kind) || !/^\d{1,15}$/.test(String(id))) return null;
    const collection = await cached(`${kind}:${id}`, COLLECTION_CACHE_MS, async () => {
      const { items, album, ...rest } = await loaders[kind](id);
      return { kind, id: Number(id), ...rest, tracks: items.slice(0, MAX_TRACKS).map((track) => presentTrack(track, album)) };
    });
    keep(collection.tracks);
    return collection;
  };

  /** Quem mais aparece na parada do Brasil. */
  const getTopArtists = async (chart) => {
    const total = new Map();
    for (const { artist } of chart.tracks) total.set(artist, (total.get(artist) || 0) + 1);
    const names = [...total].sort((a, b) => b[1] - a[1]).slice(0, HOME_ARTISTS).map(([name]) => name);
    const found = await Promise.allSettled(names.map((name) => request(`/search/artist?${new URLSearchParams({ q: name, limit: "1" })}`)));
    return found.map(({ value }) => value?.data?.[0]).filter(Boolean).map(presentArtist);
  };

  const getHome = () => cached("inicio", COLLECTION_CACHE_MS, async () => {
    const chart = await getCollection("playlist", CHART_ID);
    const shelves = await Promise.all(SHELVES.map(async ({ title, ids }) => {
      const found = await Promise.allSettled(ids.map((id) => getCollection("playlist", id)));
      const items = found.map(({ value }) => value).filter((item) => item?.tracks.length);
      return { title, items: items.map(({ kind, id, title: name, cover, tracks }) => ({ kind, id, title: name, cover, subtitle: `${tracks.length} músicas` })) };
    }));
    return { chart: { id: chart.id, title: chart.title, tracks: chart.tracks.slice(0, CHART_TRACKS) }, shelves: shelves.filter(({ items }) => items.length), artists: await getTopArtists(chart) };
  });

  const search = async (query) => {
    const read = (path, limit) => request(`${path}?${new URLSearchParams({ q: query, limit })}`);
    const result = await cached(`busca:${query.toLowerCase()}`, SEARCH_CACHE_MS, async () => {
      const [tracks, artists, albums] = await Promise.all([read("/search", "25"), read("/search/artist", "4"), read("/search/album", "6")]);
      // Quem busca o nome de um artista espera primeiro as mais ouvidas dele, e não participações.
      const artist = artists.data?.find(({ name }) => toKey(name) === toKey(query));
      const top = artist ? (await request(`/artist/${artist.id}/top?limit=10`).catch(() => ({}))).data || [] : [];
      const isOwn = (track) => toKey(track.artist?.name) === toKey(query);
      const ordered = [...top.filter(isOwn), ...top.filter((track) => !isOwn(track)), ...(tracks.data || [])];
      const unique = new Map(ordered.map((track) => [track.id, track]));
      return { tracks: [...unique.values()].map((track) => presentTrack(track)), artists: (artists.data || []).map(presentArtist), albums: (albums.data || []).map(presentAlbum) };
    });
    keep(result.tracks);
    return result;
  };

  /** Poucos resultados, para aparecer enquanto a pessoa digita. */
  const suggest = (query) => cached(`sugestao:${toKey(query)}`, SEARCH_CACHE_MS, async () => {
    const read = (path, limit) => request(`${path}?${new URLSearchParams({ q: query, limit })}`);
    const [artists, tracks] = await Promise.all([read("/search/artist", "2"), read("/search", "5")]);
    const songs = keep((tracks.data || []).map((track) => presentTrack(track)));
    return [...(artists.data || []).map(presentArtist), ...songs.map((track) => ({ kind: "track", ...track }))];
  });

  /** Faixa pelo código "deezer:123". */
  const getTrack = async (key) => {
    if (known.has(key)) return known.get(key);
    const data = await request(`/track/${key.slice("deezer:".length)}`);
    return keep([presentTrack(data)])[0];
  };

  /** O endereço da prévia vence em minutos, então é pedido de novo a cada vez. */
  const getPreviewUrl = async (key) => (await request(`/track/${key.slice("deezer:".length)}`)).preview || null;

  return { getCollection, getHome, getPreviewUrl, getTrack, search, suggest };
}

module.exports = { createDeezerCatalog };
