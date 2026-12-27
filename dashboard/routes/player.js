const express = require("express");
const { rateLimit } = require("express-rate-limit");
const { themes } = require("../../handlers/guessSong");
const { PlaylistError } = require("../../handlers/playlistStore");
const { getBotBan } = require("../../handlers/devUtils");
const { getBotData } = require("../viewData");
const { createWebPlayer } = require("../webPlayer");

/** Avisos do Lavalink que já estão escritos para quem usa. */
const FRIENDLY_ERROR = /fora do ar|partida de Adivinhe/;

/** King Player: a tela de app de música e a API dela. */
module.exports = ({ client, websiteInfo, checkAuth, checkApiAuth, resolveCallbackForRequest, player = createWebPlayer({ client }) }) => {
  const router = express.Router();
  const themeList = Object.entries(themes).map(([id, { label }]) => ({ id, label }));

  /** Com música tocando, a página já abre nela. */
  const isPlaying = (userId) => {
    const voice = player.describeVoice(userId);
    return Boolean(voice && client.distube.getQueue(voice.guildId)?.songs?.length);
  };
  router.get("/player", checkAuth, (req, res) => res.render("king-player", {
    startView: isPlaying(req.user.id) && !req.query.q ? "now" : "home",
    req, user: req.user, bot: getBotData(client), websiteInfo, callback: resolveCallbackForRequest(req), themes: themeList,
  }));

  const searchLimit = rateLimit({
    windowMs: 60 * 1000,
    limit: 20,
    keyGenerator: (req) => req.user.id,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => res.status(429).json({ ok: false, message: "Muitas buscas seguidas. Espere um minuto." }),
  });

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
  router.get("/api/player/search", checkApiAuth, searchLimit, api(async (req) => ({ tracks: await player.search(text(req.query.q)) })));
  router.get("/api/player/mix/:theme", checkApiAuth, searchLimit, api(async (req) => ({ tracks: await player.getMix(req.params.theme) })));
  router.get("/api/player/playlists", checkApiAuth, api(async (req) => ({ playlists: await player.listPlaylists(req.user.id) })));
  router.get("/api/player/playlist", checkApiAuth, api(async (req) => ({ playlist: await player.getPlaylist(req.user.id, readPlaylist(req.query)) })));
  router.post("/api/player/playlists", checkApiAuth, denyBanned, api(async (req) => ({
    message: await player.editPlaylist(req.user.id, { action: text(req.body?.action), name: text(req.body?.name), id: text(req.body?.id), entry: text(req.body?.entry) }),
  })));
  router.post("/api/player/play", checkApiAuth, denyBanned, api(async (req) => ({
    message: await player.play(req.user.id, {
      id: text(req.body?.id),
      playlist: req.body?.playlist ? readPlaylist(req.body.playlist) : null,
      now: req.body?.now === true,
    }),
  })));

  return router;
};
