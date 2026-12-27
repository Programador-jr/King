const express = require("express");
const { PermissionFlagsBits } = require("discord.js");
const BotConfig = require("../../botconfig/config.json");
const BotFilters = require("../../botconfig/filters.json");
const BotEmojis = require("../../botconfig/emojis.json");
const { YT_MIXES, SPOTIFY_MIXES } = require("../../handlers/customMixes");
const { getSongSearchData, getLyricsWithFallback } = require("../../handlers/lyricsService");
const { getCoverColor } = require("../../handlers/coverColor");
const { announceVote, requestSkip } = require("../../handlers/skipVote");
const { getBotData, getQueueBotData } = require("../viewData");
const { MESSAGES, canRunAction, fetchMember, getAccessLevel } = require("../playerAccess");
const { createPlayerHub, songKey } = require("../playerStream");

const MAX_VOLUME = 150;

/** Fila, letras e controles do player. */
module.exports = ({
  client,
  websiteInfo,
  checkAuth,
  checkApiAuth,
  resolveCallbackForRequest,
}) => {
    const router = express.Router();
    const hub = createPlayerHub({ client });

    /** Quem esta vendo a pagina, com o membro do servidor quando ha login. */
    const getViewer = async (req, guild) => {
      const userId = req.isAuthenticated() ? req.user?.id : null;
      return { userId, member: await fetchMember(guild, userId) };
    };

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
      const guild = client.guilds.cache.get(String(req.params.guildID || ""));
      res.render("queue", {
        playerState: guild ? hub.getState(guild.id, await getViewer(req, guild)) : null,
        maxVolume: MAX_VOLUME,
        req: req,
        user: req.isAuthenticated() ? req.user : null,
        guild,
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

    // Estado do player ao vivo. Aberto a visitantes, como a propria pagina da fila.
    router.get("/api/queue/:guildID/events", async (req, res) => {
      const guild = client.guilds.cache.get(String(req.params.guildID || ""));
      if (!guild) return res.status(404).json({ ok: false, message: "Servidor não encontrado." });
      const viewer = await getViewer(req, guild);
      if (req.destroyed || res.destroyed) return undefined;
      if (!hub.subscribe(guild.id, viewer, res)) {
        return res.status(503).json({ ok: false, message: "Muitas pessoas acompanhando o player agora." });
      }
      return undefined;
    });

    router.get("/api/queue/:guildID/lyrics", async (req, res) => {
      try {
        const guildId = String(req.params.guildID || "");
        const guild = client.guilds.cache.get(guildId);
        if (!guild) {
          return res.status(404).json({ ok: false, message: "Servidor não encontrado." });
        }

        const queue = client.distube.getQueue(guildId);
        if (!queue || !Array.isArray(queue.songs) || queue.songs.length === 0) {
          return res.status(404).json({ ok: false, message: "Não há música tocando agora." });
        }

        const currentSong = queue.songs[0];
        const query = getSongSearchData(currentSong);
        const result = await getLyricsWithFallback({ ...query, duration: currentSong.isStream ? 0 : currentSong.duration }, {
          vagalumeApiKey: process.env.VAGALUME_API_KEY || process.env.VAGALUME_KEY || "",
        });

        if (!result?.lyrics) {
          return res.status(404).json({
            ok: false,
            message: "Não encontrei letra para essa música.",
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
          lines: result.lines || [],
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

    // As capas vêm de outros sites, e o navegador não deixa ler a cor delas.
    router.get("/api/queue/:guildID/color", async (req, res) => {
      const song = client.distube.getQueue(String(req.params.guildID || ""))?.songs?.[0];
      const color = await getCoverColor(song?.thumbnail).catch(() => null);
      return res.json({ ok: true, key: songKey(song), color });
    });

    router.post("/api/queue/:guildID/control", checkApiAuth, async (req, res) => {
      try {
        const guildId = String(req.params.guildID || "");
        const guild = client.guilds.cache.get(guildId);
        if (!guild) {
          return res.status(404).json({ ok: false, message: "Servidor não encontrado." });
        }

        let queue = client.distube.getQueue(guildId);
        if (!queue || !Array.isArray(queue.songs) || queue.songs.length === 0) {
          return res.status(400).json({ ok: false, message: "Não há música tocando agora." });
        }

        const action = String(req.body?.action || "").trim();
        const { member } = await getViewer(req, guild);
        const level = getAccessLevel({ client, userId: req.user?.id, member, queue });
        if (!canRunAction(level, action)) {
          return res.status(403).json({ ok: false, message: MESSAGES[level] });
        }

        // A fila pode mudar entre o clique e a chegada do pedido.
        const queueChanged = (index) => songKey(queue.songs[index]) !== String(req.body?.key || "");
        const replyQueueChanged = () => res.status(409).json({ ok: false, message: "A fila mudou. Confira e tente de novo." });
        let message = "Ação executada.";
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
              message = "Reprodução retomada.";
            } else {
              await queue.pause();
              message = "Reprodução pausada.";
            }
            break;
          }
          case "skip": {
            const vote = requestSkip({ client, member, queue });
            if (vote.status === "no-next") {
              return res.status(400).json({ ok: false, message: "Não há música para pular." });
            }
            if (vote.status === "other-channel") {
              return res.status(403).json({ ok: false, message: MESSAGES.voice });
            }
            if (vote.status === "voted" || vote.status === "repeated") {
              const text = vote.status === "voted" ? "Voto registrado" : "Você já votou";
              if (vote.status === "voted") {
                const channel = client.channels?.cache?.get(client.lavalink?.getPlayer?.(guildId)?.textChannelId);
                void announceVote({ channel, member, ...vote });
              }
              return res.json({ ok: true, message: `${text}: ${vote.votes}/${vote.needed}.`, hasQueue: true });
            }
            await queue.skip();
            message = vote.status === "passed" ? "Votação aprovada, música pulada." : "Música pulada.";
            break;
          }
          case "previous": {
            if (!Array.isArray(queue.previousSongs) || queue.previousSongs.length === 0) {
              return res.status(400).json({ ok: false, message: "Não há música anterior." });
            }
            await queue.previous();
            message = "Voltando para a música anterior.";
            break;
          }
          case "shuffle": {
            await queue.shuffle();
            message = "Fila embaralhada.";
            break;
          }
          case "toggle_autoplay": {
            await queue.toggleAutoplay();
            message = queue.autoplay ? "Fila infinita ligada." : "Fila infinita desligada.";
            break;
          }
          case "loop_cycle": {
            const nextMode = queue.repeatMode === 2 ? 0 : queue.repeatMode + 1;
            await queue.setRepeatMode(nextMode);
            message = nextMode === 2 ? "Loop da fila ativado." : nextMode === 1 ? "Loop da música ativado." : "Loop desativado.";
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
              return res.status(400).json({ ok: false, message: "Índice de música inválido." });
            }
            if (queueChanged(index)) return replyQueueChanged();
            if (index === 0) {
              await queue.seek(0);
              message = "Reiniciando música atual.";
            } else {
              await queue.jump(index);
              message = `Tocando a música #${index + 1}.`;
            }
            break;
          }
          case "move": {
            const index = Number(req.body?.index);
            const to = Number(req.body?.to);
            const valid = (value) => Number.isInteger(value) && value > 0 && value < queue.songs.length;
            if (!valid(index) || !valid(to)) {
              return res.status(400).json({ ok: false, message: "Posição inválida." });
            }
            if (queueChanged(index)) return replyQueueChanged();
            if (index !== to) await queue.move(index, to);
            message = `Música movida para a posição ${to + 1}.`;
            break;
          }
          case "set_volume": {
            const volume = req.body?.volume === "" || req.body?.volume === null ? NaN : Number(req.body?.volume);
            if (!Number.isInteger(volume) || volume < 0 || volume > MAX_VOLUME) {
              return res.status(400).json({ ok: false, message: `O volume vai de 0 a ${MAX_VOLUME}.` });
            }
            await queue.setVolume(volume);
            message = `Volume em ${volume}%.`;
            break;
          }
          case "seek_seconds": {
            const currentSong = queue.songs?.[0];
            const duration = Number(currentSong?.duration || 0);
            if (!Number.isFinite(duration) || duration <= 0) {
              return res.status(400).json({ ok: false, message: "Esta música não permite alterar o tempo." });
            }
            const rawSeconds = Number(req.body?.seconds);
            if (!Number.isFinite(rawSeconds)) {
              return res.status(400).json({ ok: false, message: "Tempo inválido." });
            }
            const maxSeek = Math.max(0, Math.floor(duration) - 1);
            const target = Math.min(maxSeek, Math.max(0, Math.floor(rawSeconds)));
            await queue.seek(target);
            message = `Tempo ajustado para ${formatClock(target)}.`;
            break;
          }
          default:
            return res.status(400).json({ ok: false, message: "Ação inválida." });
        }

        hub.notify(guildId);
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
      return res.redirect("/?error=" + encodeURIComponent("Entre com o Discord primeiro."));
      if(!req.user.guilds)
      return res.redirect("/?error=" + encodeURIComponent("O Discord não enviou seus servidores. Entre de novo."));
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
