const express = require("express");
const { rateLimit } = require("express-rate-limit");
const { PlaylistError } = require("../../handlers/playlistStore");
const { createSongPreviews } = require("../../handlers/songPreviews");
const { getBotBan } = require("../../handlers/devUtils");
const { getBotData } = require("../viewData");
const { getCoverColor } = require("../../handlers/coverColor");
const { getLyricsWithFallback, getSongSearchData } = require("../../handlers/lyricsService");
const { createWebPlayer } = require("../webPlayer");

/** As prévias oficiais do Deezer têm 30 segundos. */
const PREVIEW_SECONDS = 30;
/** Avisos do Lavalink que já estão escritos para quem usa. */
const FRIENDLY_ERROR = /fora do ar|partida de Adivinhe/;

/** Só capas dos serviços de música: o endereço vem do navegador. */
const COVER_HOST = /(^|\.)(dzcdn\.net|ytimg\.com|ggpht\.com|googleusercontent\.com)$/;
const isCover = (value) => {
  try {
    const { protocol, hostname } = new URL(value);
    return protocol === "https:" && COVER_HOST.test(hostname);
  } catch {
    return false;
  }
};

/** King Player: a tela de app de música e a API dela. */
module.exports = ({ client, websiteInfo, checkAuth, checkApiAuth, resolveCallbackForRequest, player = createWebPlayer({ client }), previews = createSongPreviews() }) => {
  const router = express.Router();

  /** Com música tocando, a página já abre nela. */
  const isPlaying = (userId) => {
    const voice = player.describeVoice(userId);
    return Boolean(voice && client.distube.getQueue(voice.guildId)?.songs?.length);
  };
  router.get("/player", checkAuth, (req, res) => res.render("king-player", {
    startView: isPlaying(req.user.id) && !req.query.q ? "now" : "home",
    req, user: req.user, bot: getBotData(client), websiteInfo, callback: resolveCallbackForRequest(req),
  }));

  const limitTo = (limit) => rateLimit({
    windowMs: 60 * 1000,
    limit,
    keyGenerator: (req) => req.user.id,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => res.status(429).json({ ok: false, message: "Muitos pedidos seguidos. Espere um minuto." }),
  });
  const searchLimit = limitTo(20);
  const browseLimit = limitTo(60);

  const api = (handler) => async (req, res) => {
    try {
      return res.json({ ok: true, ...await handler(req) });
    } catch (error) {
      if (error instanceof PlaylistError || FRIENDLY_ERROR.test(error?.message)) return res.status(400).json({ ok: false, message: error.message });
      console.error("[King Player] Falha:", error?.message || error);
      return res.status(500).json({ ok: false, message: "Não consegui concluir agora. Tente de novo em instantes." });
    }
  };
  const denyBanned = async (req, res, next) => {
    const ban = await getBotBan(req.user.id).catch(() => null);
    return ban ? res.status(403).json({ ok: false, message: "Você está impedido de usar o King." }) : next();
  };
  const text = (value) => (typeof value === "string" ? value : "");
  const readPlaylist = (source) => ({ scope: source?.scope === "servidor" ? "servidor" : "usuario", name: text(source?.name) });

  router.get("/api/player/voice", checkApiAuth, api(async (req) => ({ voice: player.describeVoice(req.user.id) })));
  router.get("/api/player/search", checkApiAuth, searchLimit, api(async (req) => (req.query.source === "youtube"
    ? { tracks: await player.search(text(req.query.q)), artists: [], albums: [], source: "youtube" }
    : player.searchCatalog(text(req.query.q)))));
  // Ouvir no próprio navegador, sem canal de voz.
  router.get("/api/player/videos/:id", checkApiAuth, denyBanned, browseLimit, api(async (req) => ({ videos: await player.getVideos(req.params.id) })));
  router.get("/api/player/related/:id", checkApiAuth, denyBanned, searchLimit, api(async (req) => ({ tracks: await player.getRelated(req.params.id) })));
  router.get("/api/player/color", checkApiAuth, browseLimit, api(async (req) => ({
    color: isCover(req.query.cover) ? await getCoverColor(req.query.cover).catch(() => null) : null,
  })));
  router.get("/api/player/lyrics", checkApiAuth, searchLimit, api(async (req) => {
    const [name, artist] = [text(req.query.title).slice(0, 200), text(req.query.artist).slice(0, 200)];
    const query = getSongSearchData({ name, artist, uploader: { name: artist } });
    const found = name && await getLyricsWithFallback({ ...query, duration: Number(req.query.duration) || 0 }, { vagalumeApiKey: process.env.VAGALUME_API_KEY || process.env.VAGALUME_KEY || "" });
    if (!found?.lyrics) throw new PlaylistError("Não encontrei letra para essa música.");
    return { song: { source: found.source || "desconhecida" }, lyrics: found.lyrics, lines: found.lines || [] };
  }));
  router.get("/api/player/suggest", checkApiAuth, browseLimit, api(async (req) => ({ items: await player.suggest(text(req.query.q)) })));
  router.get("/api/player/home", checkApiAuth, api(async () => ({ home: await player.getHome() })));
  router.get("/api/player/collection/:kind/:id", checkApiAuth, browseLimit, api(async (req) => ({ collection: await player.getCollection(req.params) })));
  router.get("/api/player/preview/:id", checkApiAuth, browseLimit, async (req, res) => {
    try {
      const clip = await previews.readClip({ url: await player.getPreviewUrl(req.params.id) }, PREVIEW_SECONDS);
      return res.set("cache-control", "private, max-age=600").type("audio/mpeg").send(clip);
    } catch (error) {
      if (!(error instanceof PlaylistError)) console.error("[King Player] Prévia falhou:", error?.message || error);
      return res.status(404).json({ ok: false, message: "Esta prévia não está disponível agora." });
    }
  });
  router.get("/api/player/playlists", checkApiAuth, api(async (req) => ({ playlists: await player.listPlaylists(req.user.id) })));
  router.get("/api/player/playlist", checkApiAuth, api(async (req) => ({ playlist: await player.getPlaylist(req.user.id, readPlaylist(req.query)) })));
  router.post("/api/player/playlists", checkApiAuth, denyBanned, api(async (req) => ({
    message: await player.editPlaylist(req.user.id, { action: text(req.body?.action), name: text(req.body?.name), id: text(req.body?.id), entry: text(req.body?.entry) }),
  })));
  router.post("/api/player/play", checkApiAuth, denyBanned, api(async (req) => ({
    message: await player.play(req.user.id, {
      id: text(req.body?.id),
      playlist: req.body?.playlist ? readPlaylist(req.body.playlist) : null,
      collection: req.body?.collection ? { kind: text(req.body.collection.kind), id: String(req.body.collection.id ?? "") } : null,
      now: req.body?.now === true,
    }),
  })));

  return router;
};
