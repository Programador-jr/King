/** Prévias oficiais das músicas. Trocar a fonte do quiz é trocar só este arquivo. */
const { isCorrectTrack } = require("./guessSong");

const SEARCH_URL = "https://api.deezer.com/search";
const PREVIEW_HOST = /(^|\.)dzcdn\.net$/;
const TIMEOUT_MS = 6000;
/** O endereço da prévia vence em cerca de 15 minutos. */
const CACHE_MS = 8 * 60 * 1000;
const MAX_CACHED = 300;
/** O Deezer aceita 50 buscas a cada 5 segundos. */
const SEARCH_WINDOW_MS = 5000;
const MAX_SEARCHES = 25;
/** As prévias são MP3 de 128 kbps. */
const BYTES_PER_SECOND = 16000;
/** Folga para o último pedaço do trecho não ser cortado pelo decodificador. */
const EXTRA_BYTES = 4000;
const OTHER_VERSION = /\b(ao vivo|live|remix|karaok[eê]|cover|instrumental|ac[uú]stic[oa]|acoustic|sped up|slowed|vers[aã]o|version)\b/i;

const isPreviewUrl = (value) => {
  try {
    const { protocol, hostname } = new URL(value);
    return protocol === "https:" && PREVIEW_HOST.test(hostname);
  } catch {
    return false;
  }
};

function createSongPreviews({ fetch = globalThis.fetch, now = Date.now } = {}) {
  const cache = new Map();
  let searches = [];

  /** Prévia, capa e página da música, ou null quando o Deezer não tem. */
  async function find(song) {
    const key = `${song.title}|${song.artist}`;
    const cached = cache.get(key);
    if (cached && now() - cached.at < CACHE_MS) return cached.preview;
    searches = searches.filter((at) => now() - at < SEARCH_WINDOW_MS);
    if (searches.length >= MAX_SEARCHES) throw new Error("Muitas buscas de prévia ao mesmo tempo");
    searches.push(now());

    const query = new URLSearchParams({ limit: "10", q: `${song.title} ${song.artist}` });
    const response = await fetch(`${SEARCH_URL}?${query}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    const result = await response.json();
    // O Deezer responde 200 também quando recusa a busca.
    if (!response.ok || result.error) throw new Error(`Deezer recusou a busca: ${result.error?.message || response.status}`);
    const matches = (result.data || []).filter((track) => isPreviewUrl(track.preview)
      && isCorrectTrack({ info: { title: track.title, author: track.artist?.name } }, song));
    const track = matches.find(({ title }) => !OTHER_VERSION.test(title)) || matches[0];
    const preview = track ? { url: track.preview, cover: track.album?.cover_big || null, link: track.link || null } : null;
    cache.set(key, { at: now(), preview });
    if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value);
    return preview;
  }

  /** Só os primeiros segundos: o navegador nunca recebe mais do que o trecho liberado. Nada fica guardado aqui. */
  async function readClip(preview, seconds) {
    const limit = seconds * BYTES_PER_SECOND + EXTRA_BYTES;
    const response = await fetch(preview.url, { headers: { range: `bytes=0-${limit - 1}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error(`Prévia indisponível: ${response.status}`);
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      chunks.push(chunk);
      size += chunk.length;
      if (size >= limit) break;
    }
    return Buffer.concat(chunks).subarray(0, limit);
  }

  return { find, readClip };
}

module.exports = { createSongPreviews };
