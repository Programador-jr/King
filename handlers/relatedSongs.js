/** Escolha das músicas da fila infinita: relacionadas, sem coletâneas e sem versões repetidas. */
const MIN_DURATION_MS = 60 * 1000;
const MAX_DURATION_MS = 10 * 60 * 1000;
const MAX_PER_ARTIST = 2;

/** Vídeos com várias músicas, ou que nem são música. */
const NOT_A_SONG = /\b(full album|album completo|cd completo|dvd completo|show completo|coletanea|compilation|compilacao|playlist|megamix|mixtape|dj set|(as|os) (melhores|\d+)|top \d+|best of|greatest hits|sucessos|so as (tops|melhores)|\d+ ?(hours?|horas?)|mix (20)?\d{2}|react(ion)?|reagindo|tutorial|aula de|how to play|podcast|trailer|teaser)\b/;
/** Edições que quase ninguém quer ouvir sem pedir. "Ao vivo" fica: é a gravação oficial de muita música brasileira. */
const ALTERED = /\b(karaoke|instrumental|nightcore|sped up|speed up|slowed|reverb|8d|bass boosted|cover|remix|mashup|lo ?fi|playback|tribute|drum ?less|backing track|1 hour|loop)\b/;
const DECORATION = /\b(official|oficial|lyrics?|letra|legendado|traducao|video|videoclipe|clipe|clip|music|audio|visuali[sz]er|hd|4k|uhd|remaster(ed|izado)?|version|versao|ao vivo|live|acustic[oa]|acoustic|deluxe|single|mv|upgrade|feat|ft|part(?! \d)|prod)\b.*$/;

const normalize = (value) => String(value || "")
  .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/&/g, " e ").replace(/['’`]/g, "");
const words = (value) => value.replace(/[^\p{L}\p{N}]+/gu, " ").trim();

const artistKey = (author) => words(normalize(author).replace(/ - topic$/, "").replace(/(vevo|oficial|official)\b/g, "")).replace(/ /g, "");

/**
 * Partes do título que podem ser o nome da música. "Linkin Park - Numb (Official Video)" e "Numb" dão ["numb"].
 * Quando nenhuma parte é o artista do canal, não dá para saber qual é o nome, e voltam todas.
 */
function songNames({ title, author }) {
  const artist = artistKey(author);
  const plain = normalize(title).replace(/\([^)]*\)|\[[^\]]*\]/g, " ").split("|")[0];
  // "Evidências - Ao Vivo" e "Creep - 2008 Remaster" têm só um nome de música.
  const parts = plain.split(/\s[-–—]\s/).map((part) => words(words(part).replace(DECORATION, "")))
    .filter((part, index) => part && !(index && /^\d{4}$/.test(part)));
  const own = parts.filter((part) => part.replace(/ /g, "") !== artist);
  if (own.length > 1) return own.length < parts.length ? own.slice(0, 1) : own;
  return [own[0] || parts[0] || words(plain) || words(normalize(title))].filter(Boolean);
}

function isSameSong(left, right) {
  if (left.id && left.id === right.id) return true;
  const [a, b] = [songNames(left), songNames(right)];
  if (a.length > 1 && b.length > 1) return [...a].sort().join("|") === [...b].sort().join("|");
  if (a.some((name) => b.includes(name))) return true;
  if (a.length !== 1 || b.length !== 1 || artistKey(left.author) !== artistKey(right.author)) return false;
  return a[0].startsWith(`${b[0]} `) || b[0].startsWith(`${a[0]} `);
}

const describe = (track) => ({ id: track?.info?.identifier, title: track?.info?.title, author: track?.info?.author });

function isPlayable(track) {
  const { title, duration, isStream } = track?.info || {};
  if (isStream || !(duration >= MIN_DURATION_MS && duration <= MAX_DURATION_MS)) return false;
  const text = words(normalize(title));
  return !NOT_A_SONG.test(text) && !ALTERED.test(text);
}

/** heard: músicas já tocadas ou na fila, no formato de describe(). A ordem dos candidatos é a de relevância. */
function pickRelated(candidates, { heard, count }) {
  const picked = [];
  const skippedByArtist = [];
  const known = [...heard];
  const perArtist = new Map();
  const take = (track) => { picked.push(track); known.push(describe(track)); };
  for (const track of candidates) {
    if (picked.length >= count) break;
    const song = describe(track);
    if (!isPlayable(track) || known.some((other) => isSameSong(song, other))) continue;
    const artist = artistKey(song.author);
    const used = perArtist.get(artist) || 0;
    if (used >= MAX_PER_ARTIST) { skippedByArtist.push(track); continue; }
    perArtist.set(artist, used + 1);
    take(track);
  }
  for (const track of skippedByArtist) {
    if (picked.length >= count) break;
    if (!known.some((other) => isSameSong(describe(track), other))) take(track);
  }
  return picked;
}

const YOUTUBE_HOST = /^(www\.|m\.|music\.)?(youtube\.com|youtu\.be)$/;
/** Código do vídeo em um link de uma música só. Links de playlist devolvem null. */
function youtubeVideoId(value) {
  let url;
  try { url = new URL(value); } catch { return null; }
  if (!YOUTUBE_HOST.test(url.hostname) || url.searchParams.has("list")) return null;
  const id = url.hostname === "youtu.be" ? url.pathname.slice(1) : url.searchParams.get("v") || url.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)/)?.[1];
  return /^[\w-]{11}$/.test(id || "") ? id : null;
}

/** "Rádio" que o YouTube monta a partir de um vídeo: ele mesmo primeiro, depois as relacionadas. */
const youtubeRadio = (videoId) => `https://www.youtube.com/watch?v=${videoId}&list=RD${videoId}`;

module.exports = { describe, isPlayable, isSameSong, pickRelated, youtubeRadio, youtubeVideoId };
