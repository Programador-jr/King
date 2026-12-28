/** Faixas de álbum do YouTube Music: tocam inteiras no player oficial e mostram a capa parada no lugar de um clipe. */
const { isCorrectTrack } = require("./guessSong");
const { canonicalTrackTitle, getYoutubeClient } = require("./musicSearch");
const { isSameSong } = require("./relatedSongs");

const VIDEO_ID = /^[\w-]{11}$/;
const MAX_FOUND = 3;
const TIMEOUT_MS = 8000;
const ALBUM_TRACK = "MUSIC_VIDEO_TYPE_ATV";
/** Cada serviço escreve as participações de um jeito, então elas não contam na comparação. */
const GUESTS = /\s*[([](feat|ft|part|with|com)\b[^)\]]*[)\]]/gi;

/** "Official Video", "4K" e parecidos no título de um clipe atrapalham a busca. */
const CLIP_WORDS = /\b(official|oficial|video|clipe|lyrics?|legendado|visuali[sz]er|4k|hd)\b/i;

const typeOf = (item) => [item.endpoint, item.overlay?.content?.endpoint]
  .map((endpoint) => endpoint?.payload?.watchEndpointMusicSupportedConfigs?.watchEndpointMusicConfig?.musicVideoType).find(Boolean);

function createAlbumTracks({ getClient = getYoutubeClient } = {}) {
  const withTimeout = (promise) => {
    let timer;
    const late = new Promise((_resolve, reject) => { timer = setTimeout(() => reject(new Error("O YouTube Music demorou para responder")), TIMEOUT_MS); });
    return Promise.race([promise, late]).finally(() => clearTimeout(timer));
  };

  /** Códigos dos vídeos, da duração mais parecida para a menos. Lista vazia quando a música não tem faixa de álbum. */
  async function find({ title, artist, duration = 0 }) {
    const name = String(title || "").replace(GUESTS, "").trim();
    const search = async () => {
      const client = await getClient();
      if (!client) throw new Error("youtubei.js indisponível");
      return client.music.search(`${CLIP_WORDS.test(name) ? canonicalTrackTitle(name) : name} ${artist || ""}`.trim(), { type: "song" });
    };
    const result = await withTimeout(search());
    const items = [...(result.songs?.contents || [])].filter((item) => VIDEO_ID.test(item?.id || "") && (typeOf(item) || ALBUM_TRACK) === ALBUM_TRACK);
    const distance = (item) => (duration && item.duration?.seconds ? Math.abs(item.duration.seconds - duration) : 0);
    // O título sem o "(Ao Vivo)" acha todas as versões, e a duração escolhe a certa.
    const plain = name.replace(/\s*[([].*$/, "") || name;
    // Em um clipe o artista pode estar só no título, com o nome do canal no lugar dele.
    const isBy = (person) => Boolean(person) && isCorrectTrack({ info: { title: name, author: artist || "" } }, { title: name, artist: person });
    return items.filter((item) => {
      const author = (item.artists || []).map((person) => person.name).join(" ");
      const clean = String(item.title || "").replace(GUESTS, "");
      return isCorrectTrack({ info: { title: clean, author } }, { title: plain, artist: artist || "" })
        || (isBy(item.artists?.[0]?.name) && isSameSong({ title: clean, author: item.artists[0].name }, { title: name, author: artist || "" }));
    }).sort((a, b) => distance(a) - distance(b)).map(({ id }) => id).slice(0, MAX_FOUND);
  }

  return { find };
}

module.exports = { createAlbumTracks };
