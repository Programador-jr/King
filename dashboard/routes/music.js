const express = require("express");
const { PermissionFlagsBits } = require("discord.js");
const BotConfig = require("../../botconfig/config.json");
const BotFilters = require("../../botconfig/filters.json");
const BotEmojis = require("../../botconfig/emojis.json");
const { YT_MIXES, SPOTIFY_MIXES } = require("../../handlers/customMixes");
const { getSongSearchData, getLyricsWithFallback } = require("../../handlers/lyricsService");
const { getBotData, getQueueBotData } = require("../viewData");
const { userCanManageGuild } = require("../accessControl");

/** Fila, letras e controles do player. */
module.exports = ({
  client,
  websiteInfo,
  checkAuth,
  checkApiAuth,
  resolveCallbackForRequest,
}) => {
    const router = express.Router();

    // Queue Dash
    router.get("/queue/:guildID", async (req,res) => {
      try {
        const guildId = String(req.params.guildID || "");
        const queue = client.distube.getQueue(guildId);
        if (queue?.songs?.[0] && client.lavalink?.ensureSongStats) {
          await client.lavalink.ensureSongStats(queue.songs[0]).catch(() => {});
        }
      } catch {
        // ignore stats errors
      }
      res.render("queue", {
        req: req,
        user: req.isAuthenticated() ? req.user : null,
        guild: client.guilds.cache.get(req.params.guildID),
        bot: getQueueBotData(client),
        Permissions: PermissionFlagsBits,
        websiteInfo: websiteInfo,
        callback: resolveCallbackForRequest(req),
        categories: client.categories,
        commands: client.commands,
        BotConfig: BotConfig,
        BotFilters: BotFilters,
          SPOTIFY_MIXES: SPOTIFY_MIXES,
          YT_MIXES: YT_MIXES,
        BotEmojis: BotEmojis,
      });
    })

    router.get("/api/queue/:guildID/lyrics", async (req, res) => {
      try {
        const guildId = String(req.params.guildID || "");
        const guild = client.guilds.cache.get(guildId);
        if (!guild) {
          return res.status(404).json({ ok: false, message: "Servidor nao encontrado." });
        }

        const queue = client.distube.getQueue(guildId);
        if (!queue || !Array.isArray(queue.songs) || queue.songs.length === 0) {
          return res.status(404).json({ ok: false, message: "Nao ha musica tocando agora." });
        }

        const currentSong = queue.songs[0];
        const query = getSongSearchData(currentSong);
        const result = await getLyricsWithFallback(query, {
          vagalumeApiKey: process.env.VAGALUME_API_KEY || process.env.VAGALUME_KEY || "",
        });

        if (!result?.lyrics) {
          return res.status(404).json({
            ok: false,
            message: "Nao encontrei letra para essa musica.",
            song: {
              title: query.title || currentSong.name || "",
              artist: query.artist || currentSong.uploader?.name || "",
            },
          });
        }

        return res.json({
          ok: true,
          song: {
            title: result.title || query.title || currentSong.name || "",
            artist: result.artist || query.artist || currentSong.uploader?.name || "",
            source: result.source || "desconhecida",
          },
          lyrics: result.lyrics,
        });
      } catch (err) {
        console.error(err);
        return res.status(500).json({
          ok: false,
          message: "Falha ao buscar a letra.",
          error: String(err?.message || err),
        });
      }
    });

    router.post("/api/queue/:guildID/control", checkApiAuth, async (req, res) => {
      try {
        const guildId = String(req.params.guildID || "");
        const guild = client.guilds.cache.get(guildId);
        if (!guild) {
          return res.status(404).json({ ok: false, message: "Servidor nao encontrado." });
        }

        if (!userCanManageGuild(req, guildId)) {
          return res.status(403).json({ ok: false, message: "Voce nao tem permissao para controlar esta fila." });
        }

        let queue = client.distube.getQueue(guildId);
        if (!queue || !Array.isArray(queue.songs) || queue.songs.length === 0) {
          return res.status(400).json({ ok: false, message: "Nao ha musica tocando agora." });
        }

        const action = String(req.body?.action || "").trim();
        let message = "Acao executada.";
        const formatClock = (totalSeconds) => {
          const safe = Math.max(0, Number(totalSeconds) || 0);
          const h = Math.floor(safe / 3600);
          const m = Math.floor((safe % 3600) / 60);
          const s = Math.floor(safe % 60);
          if (h > 0) return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
          return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
        };

        switch (action) {
          case "toggle_pause": {
            if (queue.paused) {
              await queue.resume();
              message = "Reproducao retomada.";
            } else {
              await queue.pause();
              message = "Reproducao pausada.";
            }
            break;
          }
          case "skip": {
            await queue.skip();
            message = "Musica pulada.";
            break;
          }
          case "previous": {
            if (!Array.isArray(queue.previousSongs) || queue.previousSongs.length === 0) {
              return res.status(400).json({ ok: false, message: "Nao ha musica anterior." });
            }
            await queue.previous();
            message = "Voltando para a musica anterior.";
            break;
          }
          case "shuffle": {
            await queue.shuffle();
            message = "Fila embaralhada.";
            break;
          }
          case "toggle_autoplay": {
            await queue.toggleAutoplay();
            message = queue.autoplay ? "Autoplay ativado." : "Autoplay desativado.";
            break;
          }
          case "loop_cycle": {
            const nextMode = queue.repeatMode === 2 ? 0 : queue.repeatMode + 1;
            await queue.setRepeatMode(nextMode);
            message = nextMode === 2 ? "Loop da fila ativado." : nextMode === 1 ? "Loop da musica ativado." : "Loop desativado.";
            break;
          }
          case "stop": {
            await queue.stop();
            message = "Fila encerrada.";
            break;
          }
          case "play_index": {
            const index = Number(req.body?.index);
            if (!Number.isInteger(index) || index < 0 || index >= queue.songs.length) {
              return res.status(400).json({ ok: false, message: "Indice de musica invalido." });
            }
            if (index === 0) {
              await queue.seek(0);
              message = "Reiniciando musica atual.";
            } else {
              await queue.jump(index);
              message = `Tocando a musica #${index + 1}.`;
            }
            break;
          }
          case "seek_seconds": {
            const currentSong = queue.songs?.[0];
            const duration = Number(currentSong?.duration || 0);
            if (!Number.isFinite(duration) || duration <= 0) {
              return res.status(400).json({ ok: false, message: "Esta musica nao permite alterar o tempo." });
            }
            const rawSeconds = Number(req.body?.seconds);
            if (!Number.isFinite(rawSeconds)) {
              return res.status(400).json({ ok: false, message: "Tempo invalido para seek." });
            }
            const maxSeek = Math.max(0, Math.floor(duration) - 1);
            const target = Math.min(maxSeek, Math.max(0, Math.floor(rawSeconds)));
            await queue.seek(target);
            message = `Tempo ajustado para ${formatClock(target)}.`;
            break;
          }
          default:
            return res.status(400).json({ ok: false, message: "Acao invalida." });
        }

        queue = client.distube.getQueue(guildId);
        const hasQueue = Boolean(queue && Array.isArray(queue.songs) && queue.songs.length);
        return res.json({ ok: true, message, hasQueue });
      } catch (err) {
        console.error(err);
        return res.status(500).json({
          ok: false,
          message: "Falha ao executar controle da fila.",
          error: String(err?.message || err)
        });
      }
    });

    //Queue Dashes
    router.get("/queuedashboard", checkAuth, async (req,res) => {
      if(!req.isAuthenticated() || !req.user)
      return res.redirect("/?error=" + encodeURIComponent("Login First!"));
      if(!req.user.guilds)
      return res.redirect("/?error=" + encodeURIComponent("Unable to get your Guilds!"));
      res.render("queuedashboard", {
        req: req,
        user: req.isAuthenticated() ? req.user : null,
        //guild: client.guilds.cache.get(req.params.guildID),
        bot: getBotData(client),
        Permissions: PermissionFlagsBits,
        websiteInfo: websiteInfo,
        callback: resolveCallbackForRequest(req),
        categories: client.categories,
        commands: client.commands,
        BotConfig: BotConfig,
        BotFilters: BotFilters,
          SPOTIFY_MIXES: SPOTIFY_MIXES,
          YT_MIXES: YT_MIXES,
        BotEmojis: BotEmojis,
      });
    })

    return router;
};
