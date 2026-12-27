/** Regras e acesso ao banco das playlists salvas. */
const MAX_PLAYLISTS = 25;
const MAX_TRACKS = 200;
const MAX_NAME_LENGTH = 40;

/** Erro cuja mensagem pode ser mostrada para quem usou o comando. */
class PlaylistError extends Error {}

const cleanName = (value) => String(value || "").replace(/[`*_~|<>@]/g, "").replace(/\s+/g, " ").trim();
const toKey = (value) => cleanName(value).toLowerCase();

function parseName(value) {
  const name = cleanName(value);
  if (!name) throw new PlaylistError("Informe o nome da playlist.");
  if (name.length > MAX_NAME_LENGTH) throw new PlaylistError(`O nome pode ter no máximo ${MAX_NAME_LENGTH} caracteres.`);
  return name;
}

/** Guarda só o necessário para tocar a faixa de novo. */
function serializeTrack(track) {
  const info = track?.info || {};
  if (!track?.encoded) return null;
  return {
    encoded: track.encoded,
    identifier: info.identifier || null,
    title: String(info.title || "Sem título").slice(0, 200),
    author: String(info.author || "").slice(0, 200),
    uri: info.uri || "",
    artworkUrl: info.artworkUrl || null,
    sourceName: info.sourceName || null,
    duration: Number.isFinite(info.duration) ? info.duration : 0,
    isSeekable: info.isSeekable !== false,
    isStream: Boolean(info.isStream),
  };
}

/** Volta ao formato que o Lavalink espera. */
function toLavalinkData(track) {
  const { encoded, identifier, title, author, uri, artworkUrl, sourceName, duration, isSeekable, isStream } = track;
  return { encoded, info: { identifier, title, author, uri, artworkUrl, sourceName, duration, isSeekable, isStream } };
}

function createPlaylistStore(Model = require("../databases/playlists")) {
  const filterFor = (owner, name) => ({ ownerType: owner.type, ownerId: owner.id, nameKey: toKey(name) });

  async function get(owner, name) {
    const playlist = await Model.findOne(filterFor(owner, parseName(name)));
    if (!playlist) {
      throw new PlaylistError(`Não encontrei a playlist "${cleanName(name)}" ${owner.type === "guild" ? "deste servidor" : "entre as suas"}.`);
    }
    return playlist;
  }

  /** Procura na ordem dada e devolve a primeira que existir. */
  async function findFirst(owners, name) {
    const parsed = parseName(name);
    for (const owner of owners) {
      const playlist = await Model.findOne(filterFor(owner, parsed));
      if (playlist) return playlist;
    }
    throw new PlaylistError(`Não encontrei a playlist "${parsed}".`);
  }

  async function create(owner, name, createdBy) {
    const parsed = parseName(name);
    if (await Model.countDocuments({ ownerType: owner.type, ownerId: owner.id }) >= MAX_PLAYLISTS) {
      throw new PlaylistError(`O limite é de ${MAX_PLAYLISTS} playlists.`);
    }
    try {
      return await Model.create({ ownerType: owner.type, ownerId: owner.id, name: parsed, nameKey: toKey(parsed), createdBy, tracks: [] });
    } catch (error) {
      if (error?.code === 11000) throw new PlaylistError(`Já existe uma playlist chamada "${parsed}".`);
      throw error;
    }
  }

  async function addTracks(owner, name, tracks) {
    const playlist = await get(owner, name);
    const valid = tracks.map(serializeTrack).filter(Boolean);
    if (!valid.length) throw new PlaylistError("Nenhuma música válida para adicionar.");
    const accepted = valid.slice(0, Math.max(0, MAX_TRACKS - playlist.tracks.length));
    if (!accepted.length) throw new PlaylistError(`Esta playlist já tem o limite de ${MAX_TRACKS} músicas.`);

    // A condição evita passar do limite se duas pessoas adicionarem ao mesmo tempo.
    const result = await Model.updateOne(
      { _id: playlist._id, [`tracks.${MAX_TRACKS - accepted.length}`]: { $exists: false } },
      { $push: { tracks: { $each: accepted } } },
    );
    if (!result.modifiedCount) throw new PlaylistError("A playlist mudou enquanto eu adicionava. Tente de novo.");
    return { playlist, added: accepted, ignored: valid.length - accepted.length, total: playlist.tracks.length + accepted.length };
  }

  async function removeTrack(owner, name, position) {
    const playlist = await get(owner, name);
    const track = Number.isInteger(position) ? playlist.tracks[position - 1] : null;
    if (!track) throw new PlaylistError(`Posição inválida. A playlist tem ${playlist.tracks.length} música(s).`);
    await Model.updateOne({ _id: playlist._id }, { $pull: { tracks: { _id: track._id } } });
    return { playlist, track };
  }

  async function remove(owner, name) {
    const playlist = await get(owner, name);
    await Model.deleteOne({ _id: playlist._id });
    return playlist;
  }

  const list = (owner) => Model.aggregate([
    { $match: { ownerType: owner.type, ownerId: owner.id } },
    { $sort: { nameKey: 1 } },
    { $project: { name: 1, total: { $size: "$tracks" }, cover: { $arrayElemAt: ["$tracks.artworkUrl", 0] } } },
  ]);

  return { addTracks, create, findFirst, get, list, remove, removeTrack };
}

module.exports = {
  MAX_NAME_LENGTH, MAX_PLAYLISTS, MAX_TRACKS, PlaylistError,
  cleanName, createPlaylistStore, serializeTrack, toLavalinkData,
};
