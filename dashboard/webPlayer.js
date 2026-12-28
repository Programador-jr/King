/** King Player: busca, playlists e envio de músicas para o canal de voz em que a pessoa está. */
const { createPlaylistStore, serializeTrack, PlaylistError } = require("../handlers/playlistStore");
const { requireVoiceChannel } = require("../handlers/playlistActions");
const { createAlbumTracks } = require("../handlers/albumTracks");
const { createDeezerCatalog } = require("../handlers/deezerCatalog");
const { isCorrectTrack } = require("../handlers/guessSong");
const { needsPanelChannel, pickPanelChannel } = require("../handlers/panelChannel");
const { describe, pickRelated, youtubeRadio } = require("../handlers/relatedSongs");
const { getAccessLevel } = require("./playerAccess");

const VIDEO_ID = /^[\w-]{11}$/;
const MAX_VIDEOS = 3;
/** As faixas de álbum do YouTube têm só a capa parada como imagem. A capa delas vem deste endereço, e a dos clipes não. */
const ALBUM_ART = /^https:\/\/[\w.-]+\.(googleusercontent|ggpht)\.com\//;
const MAX_RELATED = 15;
const RELATED_CACHE_MS = 60 * 60 * 1000;
const SEARCH_CACHE_MS = 10 * 60 * 1000;
const MAX_RESULTS = 20;
const MAX_CACHED_SEARCHES = 300;
/** Músicas já mostradas: tocar uma delas não precisa de outra busca. */
const MAX_CACHED_TRACKS = 4000;
/** Buscas de todo o site por minuto. Muitas seguidas fazem o YouTube limitar também o /play. */
const MAX_SEARCHES_PER_MINUTE = 40;
const MAX_QUERY_LENGTH = 200;
const TRACK_ID = /^[\w:./-]{1,200}$/;
const DEEZER_ID = /^deezer:\d{1,15}$/;
/** Playlists do Deezer entram na fila aos poucos, para as buscas não limitarem o /play. */
const MAX_COLLECTION_TRACKS = 25;
const FILL_GAP_MS = 4000;
/** Sem o mesmo título e artista, só vale um vídeo com quase a mesma duração. */
const SAME_LENGTH_SECONDS = 2;

const presentTrack = (track) => ({
  id: track.identifier,
  title: track.title,
  artist: String(track.author || "").replace(/ - Topic$/, ""),
  cover: /^https:\/\//.test(track.artworkUrl || "") ? track.artworkUrl : null,
  duration: Math.floor((track.duration || 0) / 1000),
  isStream: Boolean(track.isStream),
});

/** Guarda os mais recentes e descarta os mais antigos. */
function remember(cache, key, value, limit) {
  cache.delete(key);
  cache.set(key, value);
  if (cache.size > limit) cache.delete(cache.keys().next().value);
}

function createWebPlayer({ client, store = createPlaylistStore(), catalog = createDeezerCatalog(), albumTracks = createAlbumTracks(), now = Date.now, wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms).unref?.(); }) }) {
  const searches = new Map();
  const tracks = new Map();
  /** Faixas de álbum de cada música, para tocar no navegador com a capa no lugar de um clipe. */
  const albumVideos = new Map();
  /** Última playlist do Deezer que está entrando na fila de cada servidor. */
  const fills = new Map();
  let recentSearches = [];

  const keep = (found) => found.map(serializeTrack).filter((track) => track?.identifier).map((track) => {
    remember(tracks, track.identifier, track, MAX_CACHED_TRACKS);
    return presentTrack(track);
  });

  const load = async (query) => {
    recentSearches = recentSearches.filter((at) => now() - at < 60 * 1000);
    if (recentSearches.length >= MAX_SEARCHES_PER_MINUTE) throw new PlaylistError("Muita gente buscando agora. Tente de novo em instantes.");
    recentSearches.push(now());
    return (await client.lavalink.searchWithoutPlayer(query, client.user)).tracks;
  };

  /** Pedidos iguais ao mesmo tempo esperam a mesma busca. Uma falha não fica guardada. */
  const cached = (key, duration, run) => {
    const saved = searches.get(key);
    if (saved && now() - saved.at < duration) return saved.result;
    const result = run();
    remember(searches, key, { at: now(), result }, MAX_CACHED_SEARCHES);
    result.catch(() => searches.delete(key));
    return result;
  };

  const search = (value) => {
    const query = String(value || "").trim().slice(0, MAX_QUERY_LENGTH);
    if (!query) return Promise.resolve([]);
    return cached(`busca:${query.toLowerCase()}`, SEARCH_CACHE_MS, async () => keep((await load(query)).slice(0, MAX_RESULTS)));
  };

  /** Links e buscas no YouTube vão para o Lavalink. O resto vem do catálogo do Deezer. */
  const searchCatalog = async (value) => {
    const query = String(value || "").trim().slice(0, MAX_QUERY_LENGTH);
    if (!query) return { tracks: [], artists: [], albums: [] };
    if (/^https?:\/\//i.test(query)) return { tracks: await search(query), artists: [], albums: [], source: "youtube" };
    const found = await catalog.search(query).catch((error) => {
      console.warn("[King Player] Busca no Deezer falhou:", error?.message || error);
      return null;
    });
    if (found?.tracks.length) return { ...found, source: "deezer" };
    return { tracks: await search(query), artists: found?.artists || [], albums: [], source: "youtube" };
  };

  /** Servidor em que a pessoa está em uma chamada agora, ou null. */
  const findVoice = (userId) => {
    for (const guild of client.guilds.cache.values()) {
      const state = guild.voiceStates?.cache.get(userId);
      if (state?.channelId && state.member) return { guild, member: state.member, channel: state.channel };
    }
    return null;
  };

  const requireVoice = (userId) => {
    const voice = findVoice(userId);
    if (!voice) throw new PlaylistError("Entre em um canal de voz de um servidor com o King para tocar.");
    return voice;
  };

  const ownerFor = (userId, scope) => (scope === "servidor" ? { type: "guild", id: requireVoice(userId).guild.id } : { type: "user", id: userId });

  /** Sugestões são um extra: sem elas a busca continua funcionando. */
  const suggest = async (value) => {
    const query = String(value || "").trim().slice(0, 60);
    if (query.length < 2 || /^https?:/i.test(query)) return [];
    return catalog.suggest(query).catch(() => []);
  };

  const pickAlbumVideos = (found) => found
    .filter(({ info }) => ALBUM_ART.test(info?.artworkUrl || "") && VIDEO_ID.test(info.identifier))
    .map(({ info }) => info.identifier).slice(0, MAX_VIDEOS);

  /** Acha no YouTube a gravação da faixa do Deezer e mantém o nome e a capa do Deezer. */
  const resolveDeezer = async (key) => {
    const song = await catalog.getTrack(key).catch(() => null);
    if (!song) throw new PlaylistError("Não encontrei esta música no Deezer.");
    const distance = (track) => Math.abs((track.info?.duration || 0) / 1000 - song.duration);
    const found = [...await load(`${song.title} ${song.artist}`)].sort((a, b) => distance(a) - distance(b));
    const correct = found.filter((item) => isCorrectTrack(item, { title: song.shortTitle, artist: song.artist }));
    const matches = correct.length ? correct : found.filter((item) => distance(item) <= SAME_LENGTH_SECONDS);
    const saved = serializeTrack(matches[0]);
    if (!saved?.identifier) throw new PlaylistError(`Não encontrei "${song.title}" para tocar.`);
    const named = { ...saved, title: song.title, author: song.artist, artworkUrl: song.cover?.replace("/250x250-", "/500x500-") || saved.artworkUrl };
    remember(tracks, key, named, MAX_CACHED_TRACKS);
    remember(albumVideos, key, pickAlbumVideos(matches), MAX_CACHED_TRACKS);
    return named;
  };

  /** Volta ao formato salvo. Uma música que saiu do cache é buscada de novo pelo código. */
  const getTrack = async (id) => {
    const key = String(id || "");
    if (!TRACK_ID.test(key)) throw new PlaylistError("Música inválida.");
    if (tracks.has(key)) return tracks.get(key);
    if (DEEZER_ID.test(key)) return resolveDeezer(key);
    if (/^[\w-]{11}$/.test(key)) keep((await load(`https://www.youtube.com/watch?v=${key}`)).slice(0, 1));
    if (!tracks.has(key)) throw new PlaylistError("Não encontrei esta música. Busque de novo.");
    return tracks.get(key);
  };

  /**
   * Faixas de álbum em que a música toca inteira, para o player oficial do YouTube no navegador. Um clipe é
   * trocado pela faixa. A busca do Lavalink é só a reserva: quando o YouTube a limita, ela não traz as faixas.
   */
  const getVideos = async (id) => {
    if (albumVideos.get(id)?.length) return albumVideos.get(id);
    const song = DEEZER_ID.test(id) ? await catalog.getTrack(id).catch(() => null) : null;
    const track = song || await getTrack(id);
    const own = song ? [] : pickAlbumVideos([{ info: track }]);
    const wanted = song || { title: track.title, artist: String(track.author || "").replace(/ - Topic$/, ""), duration: track.duration / 1000 };
    let failure = null;
    let videos = own.length ? own : await albumTracks.find(wanted).catch((error) => { failure = error; return []; });
    if (!videos.length) {
      if (song) await getTrack(id).catch((error) => { if (!(error instanceof PlaylistError)) failure ||= error; });
      videos = albumVideos.get(id) || [];
    }
    if (videos.length) remember(albumVideos, id, videos, MAX_CACHED_TRACKS);
    else if (failure) {
      console.warn("[King Player] Busca da faixa de álbum falhou:", failure.message);
      throw new PlaylistError("O YouTube não respondeu agora. Tente de novo em instantes.");
    } else throw new PlaylistError(`"${track.title}" só toca no canal de voz.`);
    return videos;
  };

  /** Próximas da fila infinita, a partir de um vídeo. */
  const getRelated = (videoId) => {
    if (!VIDEO_ID.test(String(videoId))) return Promise.resolve([]);
    return cached(`relacionadas:${videoId}`, RELATED_CACHE_MS, async () => {
      const radio = await load(youtubeRadio(videoId));
      const seed = radio.find(({ info }) => info?.identifier === videoId);
      return keep(pickRelated(radio, { heard: seed ? [describe(seed)] : [], count: MAX_RELATED }));
    });
  };

  const getCollection = async ({ kind, id }) => {
    const collection = await catalog.getCollection(kind, id).catch(() => null);
    if (!collection?.tracks.length) throw new PlaylistError("Não consegui abrir esta lista do Deezer agora.");
    return collection;
  };

  /**
   * Completa a fila com o resto da playlist, uma música por vez. Para quando o King sai, quando outra
   * playlist começa e quando alguém tira a última música colocada, como em /clear.
   */
  const fillQueue = async (guildId, rest, last, member) => {
    const turn = {};
    fills.set(guildId, turn);
    const player = client.lavalink.getPlayer(guildId);
    let previous = last.encoded;
    for (const { id } of rest) {
      await wait(FILL_GAP_MS);
      const saved = await getTrack(id).catch(() => null);
      if (fills.get(guildId) !== turn) return;
      const current = client.lavalink.getPlayer(guildId);
      const isThere = current === player && [current?.queue?.current, ...(current?.queue?.tracks || [])].some((track) => track?.encoded === previous);
      if (!isThere) break;
      if (!saved) continue;
      await client.lavalink.addSavedTracks(current, [saved], member);
      previous = saved.encoded;
    }
    if (fills.get(guildId) === turn) fills.delete(guildId);
  };

  /** A primeira que o King conseguir tocar, e as seguintes. */
  const openCollection = async (source) => {
    const collection = await getCollection(source);
    const list = collection.tracks.slice(0, MAX_COLLECTION_TRACKS);
    for (let index = 0; index < Math.min(3, list.length); index += 1) {
      const first = await getTrack(list[index].id).catch((error) => { if (error instanceof PlaylistError) return null; throw error; });
      if (first) return { title: collection.title, first, rest: list.slice(index + 1) };
    }
    throw new PlaylistError("Não encontrei as músicas desta lista para tocar.");
  };

  /** Toca agora ou coloca na fila. Interromper quem já ouve segue as mesmas regras de DJ dos comandos. */
  const play = async (userId, { id, playlist, collection, now: playNow = false }) => {
    const { guild, member } = requireVoice(userId);
    const channel = requireVoiceChannel(member);
    const opened = collection ? await openCollection(collection) : null;
    const saved = opened ? [opened.first] : playlist ? (await store.get(ownerFor(userId, playlist.scope), playlist.name)).tracks : [await getTrack(id)];
    if (!saved.length) throw new PlaylistError("Esta playlist está vazia.");

    const queue = client.lavalink.getQueue(guild.id);
    const isPlaying = Boolean(queue?.songs?.length);
    if (isPlaying && playNow && getAccessLevel({ client, userId, member, queue }) !== "full") {
      throw new PlaylistError("Só DJs podem trocar a música agora. Coloque na fila.");
    }
    const panel = needsPanelChannel({ client, guild, voiceChannel: channel, player: client.lavalink.getPlayer(guild.id) })
      ? pickPanelChannel({ client, guild, voiceChannel: channel }) : null;
    await client.lavalink.playSavedTracks(channel, saved, {
      member,
      skip: isPlaying && playNow,
      ...(panel && { textChannel: panel, isAutomaticChannel: true }),
    });
    const place = panel && panel !== channel ? ` Painel e votação em #${panel.name}.` : "";
    if (opened) {
      fillQueue(guild.id, opened.rest, opened.first, member).catch((error) => console.warn("[King Player] A playlist parou de entrar na fila:", error?.message || error));
      return `${isPlaying && !playNow ? "Na fila" : "Tocando"}: ${opened.title}. As próximas entram aos poucos.${place}`;
    }
    const what = saved.length === 1 ? saved[0].title : `${saved.length} músicas`;
    return `${isPlaying && !playNow ? "Na fila" : "Tocando"}: ${what}${place && `.${place}`}`;
  };

  const describeVoice = (userId) => {
    const voice = findVoice(userId);
    if (!voice) return null;
    return { guildId: voice.guild.id, guildName: voice.guild.name, channelName: voice.channel?.name || "canal de voz" };
  };

  const listPlaylists = async (userId) => {
    const voice = findVoice(userId);
    const [mine, guild] = await Promise.all([store.list({ type: "user", id: userId }), voice ? store.list({ type: "guild", id: voice.guild.id }) : []]);
    const present = (scope) => ({ name, total, cover }) => ({ name, total, cover: /^https:\/\//.test(cover || "") ? cover : null, scope });
    return [...mine.map(present("usuario")), ...guild.map(present("servidor"))];
  };

  const getPlaylist = async (userId, { scope, name }) => {
    const playlist = await store.get(ownerFor(userId, scope), name);
    return { name: playlist.name, scope: scope === "servidor" ? "servidor" : "usuario", tracks: playlist.tracks.map((track) => ({ ...presentTrack(track), entry: String(track._id) })) };
  };

  const removeEntry = async (owner, name, entry) => {
    const playlist = await store.get(owner, name);
    const index = playlist.tracks.findIndex((track) => String(track._id) === String(entry));
    if (index === -1) throw new PlaylistError("Esta música já saiu da playlist.");
    await store.removeTrack(owner, name, index + 1);
  };

  /** Pelo site só as playlists da própria pessoa mudam. As do servidor continuam nos comandos. */
  const editPlaylist = async (userId, { action, name, id, entry }) => {
    const owner = { type: "user", id: userId };
    switch (action) {
      case "create": return `Playlist "${(await store.create(owner, name, userId)).name}" criada.`;
      case "add": {
        // A faixa salva usa o formato de quando foi carregada, então volta a ele antes de guardar.
        const track = await getTrack(id);
        const { playlist } = await store.addTracks(owner, name, [{ encoded: track.encoded, info: track }]);
        return `Salva em "${playlist.name}".`;
      }
      case "remove": await removeEntry(owner, name, entry); return "Música removida.";
      case "delete": return `Playlist "${(await store.remove(owner, name)).name}" excluída.`;
      default: throw new PlaylistError("Ação inválida.");
    }
  };

  const getPreviewUrl = async (id) => {
    if (!DEEZER_ID.test(String(id || ""))) throw new PlaylistError("Esta música não tem prévia.");
    const url = await catalog.getPreviewUrl(id).catch(() => null);
    if (!url) throw new PlaylistError("Esta música não tem prévia.");
    return url;
  };

  return { describeVoice, editPlaylist, getCollection, getHome: catalog.getHome, getPlaylist, getPreviewUrl, getRelated, getVideos, listPlaylists, play, search, searchCatalog, suggest };
}

module.exports = { createWebPlayer, MAX_SEARCHES_PER_MINUTE };
