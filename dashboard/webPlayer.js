/** King Player: busca, playlists e envio de músicas para o canal de voz em que a pessoa está. */
const { createPlaylistStore, serializeTrack, PlaylistError } = require("../handlers/playlistStore");
const { requireVoiceChannel } = require("../handlers/playlistActions");
const { describe, pickRelated, youtubeRadio } = require("../handlers/relatedSongs");
const { getSongs, themes } = require("../handlers/guessSong");
const { getAccessLevel } = require("./playerAccess");

const SEARCH_CACHE_MS = 10 * 60 * 1000;
const MIX_CACHE_MS = 3 * 60 * 60 * 1000;
const MAX_RESULTS = 20;
const MAX_CACHED_SEARCHES = 300;
/** Músicas já mostradas: tocar uma delas não precisa de outra busca. */
const MAX_CACHED_TRACKS = 4000;
/** Buscas de todo o site por minuto. Muitas seguidas fazem o YouTube limitar também o /play. */
const MAX_SEARCHES_PER_MINUTE = 40;
const MAX_QUERY_LENGTH = 200;
const TRACK_ID = /^[\w:./-]{1,200}$/;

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

function createWebPlayer({ client, store = createPlaylistStore(), now = Date.now, random = Math.random }) {
  const searches = new Map();
  const tracks = new Map();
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

  /** Mistura do tema: parte de uma música conhecida e segue pelas relacionadas. */
  const getMix = (theme) => {
    if (!Object.hasOwn(themes, theme)) return Promise.reject(new PlaylistError("Este estilo não existe."));
    return cached(`mix:${theme}`, MIX_CACHE_MS, async () => {
      const songs = getSongs(theme);
      const { title, artist } = songs[Math.floor(random() * songs.length)];
      const [seed] = await load(`${title} ${artist}`);
      const radio = seed.info.sourceName === "youtube" ? await load(youtubeRadio(seed.info.identifier)) : [];
      return keep([seed, ...pickRelated(radio, { heard: [describe(seed)], count: MAX_RESULTS - 1 })]);
    });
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

  /** Volta ao formato salvo. Uma música que saiu do cache é buscada de novo pelo código. */
  const getTrack = async (id) => {
    const key = String(id || "");
    if (!TRACK_ID.test(key)) throw new PlaylistError("Música inválida.");
    if (tracks.has(key)) return tracks.get(key);
    if (/^[\w-]{11}$/.test(key)) keep((await load(`https://www.youtube.com/watch?v=${key}`)).slice(0, 1));
    if (!tracks.has(key)) throw new PlaylistError("Não encontrei esta música. Busque de novo.");
    return tracks.get(key);
  };

  /** Toca agora ou coloca na fila. Interromper quem já ouve segue as mesmas regras de DJ dos comandos. */
  const play = async (userId, { id, playlist, now: playNow = false }) => {
    const { guild, member } = requireVoice(userId);
    const channel = requireVoiceChannel(member);
    const saved = playlist ? (await store.get(ownerFor(userId, playlist.scope), playlist.name)).tracks : [await getTrack(id)];
    if (!saved.length) throw new PlaylistError("Esta playlist está vazia.");

    const queue = client.lavalink.getQueue(guild.id);
    const isPlaying = Boolean(queue?.songs?.length);
    if (isPlaying && playNow && getAccessLevel({ client, userId, member, queue }) !== "full") {
      throw new PlaylistError("Só DJs podem trocar a música agora. Coloque na fila.");
    }
    await client.lavalink.playSavedTracks(channel, saved, {
      member,
      skip: isPlaying && playNow,
      // Sem uma conversa em andamento, o painel da música vai para o chat do próprio canal de voz.
      ...(!client.lavalink.getPlayer(guild.id) && { textChannel: channel }),
    });
    const what = saved.length === 1 ? saved[0].title : `${saved.length} músicas`;
    return isPlaying && !playNow ? `Na fila: ${what}` : `Tocando: ${what}`;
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

  return { describeVoice, editPlaylist, getMix, getPlaylist, listPlaylists, play, search };
}

module.exports = { createWebPlayer, MAX_SEARCHES_PER_MINUTE };
