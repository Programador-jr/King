const express = require("express");
const { PermissionFlagsBits } = require("discord.js");
const BotConfig = require("../../botconfig/config.json");
const BotFilters = require("../../botconfig/filters.json");
const BotEmojis = require("../../botconfig/emojis.json");
const { YT_MIXES, SPOTIFY_MIXES } = require("../../handlers/customMixes");
const { getBotData } = require("../viewData");
const { setStay247 } = require("../../handlers/stay247");
const { WELCOME_DEFAULTS, normalizeWelcome } = require("../../handlers/welcome");

/** Canal de texto em que o bot consegue escrever, ou null. */
async function findWritableChannel(guild, channelId, botUser) {
  const channel = guild.channels.cache.get(channelId) || await guild.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased?.() || channel.isThread?.()) return null;
  return channel.permissionsFor(botUser)?.has(["ViewChannel", "SendMessages", "EmbedLinks"]) ? channel : null;
}

const DASHBOARD_HIDDEN_FILTERS = new Set(["custombassboost", "clear"]);
const sanitizeDashboardFilters = (filtersInput) => {
  const filtersArray = Array.isArray(filtersInput)
    ? filtersInput
    : filtersInput
      ? [filtersInput]
      : [];

  const unique = [...new Set(filtersArray.map((filter) => String(filter || "").trim()).filter(Boolean))];
  return unique.filter((filter) => Object.prototype.hasOwnProperty.call(BotFilters, filter) && !DASHBOARD_HIDDEN_FILTERS.has(filter));
};

const normalizeSettingsArray = (value) => {
  const values = Array.isArray(value)
    ? value
    : value
      ? [value]
      : [];
  return [...new Set(values.map((item) => String(item || "").trim()).filter(Boolean))];
};

/** Lista de servidores e configuracoes gerais de cada um. */
module.exports = ({
  client,
  websiteInfo,
  getAuditEntries,
  checkAuth,
  resolveCallbackForRequest,
}) => {
    const router = express.Router();

    // Dashboard endpoint.
    router.get("/dashboard", checkAuth, async (req,res) => {
      if(!req.isAuthenticated() || !req.user)
      return res.redirect("/?error=" + encodeURIComponent("Login First!"));
      if(!req.user.guilds)
      return res.redirect("/?error=" + encodeURIComponent("Unable to get your Guilds!"));
        res.render("dashboard", {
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

    // Settings endpoint.
    router.get("/dashboard/:guildID", checkAuth, async (req, res) => {
      // We validate the request, check if guild exists, member is in guild and if member has minimum permissions, if not, we redirect it back.
      const guild = client.guilds.cache.get(req.params.guildID);
      if (!guild) return res.redirect("/dashboard?error=" + encodeURIComponent("Can't get Guild Information Data"));
      let member = guild.members.cache.get(req.user.id);
      if (!member) {
        try {
          member = await guild.members.fetch(req.user.id);
        } catch (err) {
          console.error(`Couldn't fetch ${req.user.id} in ${guild.name}: ${err}`);
        }
      }
      if (!member) return res.redirect("/dashboard?error=" + encodeURIComponent("Unable to fetch you, sorry!"));
      if (!member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return res.redirect("/dashboard?error=" + encodeURIComponent("You are not allowed to do that!"));
      }
      client.settings.ensure(guild.id, {
        prefix: BotConfig.prefix,
        defaultvolume: 50,
        defaultautoplay: false,
        stay247: false,
        defaultfilters: [],
        djroles: [],
        botchannel: [],
        musicChannels: [],
        confessionChannel: null,
        moderationRoles: [],
        moderationLogEnabled: false,
        moderationLogType: "channel",
        moderationLogChannelId: null,
        moderationLogWebhook: null,
        mixDefault: "youtube"
      })

      const storedDefaultFilters = client.settings.get(guild.id, "defaultfilters");
      const storedArray = Array.isArray(storedDefaultFilters) ? storedDefaultFilters.map((f) => String(f || "").trim()).filter(Boolean) : [];
      const normalizedDefaultFilters = sanitizeDashboardFilters(storedDefaultFilters);

      const isDifferent =
        storedArray.length !== normalizedDefaultFilters.length ||
        storedArray.some((filter, idx) => filter !== normalizedDefaultFilters[idx]);
      if (isDifferent) {
        client.settings.set(guild.id, normalizedDefaultFilters, "defaultfilters");
      }

      // We render template using the absolute path of the template and the merged default data with the additional data provided.
      res.render("settings", {
          auditEntries: await getAuditEntries({ guildId: guild.id }, 20),
          welcomeDefaults: WELCOME_DEFAULTS,
          req: req,
          user: req.isAuthenticated() ? req.user : null,
          guild: client.guilds.cache.get(req.params.guildID),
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
        }
      );
    });

    // Settings endpoint.
    router.post("/dashboard/:guildID", checkAuth, async (req, res) => {
      // We validate the request, check if guild exists, member is in guild and if member has minimum permissions, if not, we redirect it back.
      const guild = client.guilds.cache.get(req.params.guildID);
      if (!guild) return res.redirect("/dashboard?error=" + encodeURIComponent("Can't get Guild Information Data!"));
      let member = guild.members.cache.get(req.user.id);
      if (!member) {
        try {
          member = await guild.members.fetch(req.user.id);
        } catch (err) {
          console.error(`Couldn't fetch ${req.user.id} in ${guild.name}: ${err}`);
        }
      }
      if (!member) return res.redirect("/dashboard?error=" + encodeURIComponent("Can't Information Data about you!"));
      if (!member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return res.redirect("/dashboard?error=" + encodeURIComponent("You are not allowed to do that!"));
      }

      // Verificação de segurança para req.body
      if (!req.body) {
        console.error('[ERROR] req.body is undefined - Headers:', req.headers);
        return res.redirect("/dashboard?error=" + encodeURIComponent("Erro ao processar formulário"));
      }

      if(req.body.prefix) client.settings.set(guild.id, String(req.body.prefix).split(" ")[0], "prefix")
      if(req.body.defaultvolume) client.settings.set(guild.id, Number(req.body.defaultvolume), "defaultvolume")
      // Corrigir lógica do autoplay - só salvar se vier no formulário
      if(req.body.defaultautoplay !== undefined) {
        const autoplayValue = req.body.defaultautoplay === 'on' || req.body.defaultautoplay === 'true';
        client.settings.set(guild.id, autoplayValue, "defaultautoplay");
      }

      //mix default (spotify or youtube)
      if (req.body.mixDefault) {
        const validMixDefaults = ["spotify", "youtube"];
        const rawMixDefault = Array.isArray(req.body.mixDefault)
          ? String(req.body.mixDefault[0] || "")
          : String(req.body.mixDefault || "");
        const normalizedMixDefault = rawMixDefault.trim().toLowerCase();
        const mixDefault = validMixDefaults.includes(normalizedMixDefault) ? normalizedMixDefault : "youtube";
        client.settings.set(guild.id, mixDefault, "mixDefault");
      }

      // defaultfilters / roles / channels must always be stored as arrays
      const safeFilters = sanitizeDashboardFilters(req.body.defaultfilters);
      client.settings.set(guild.id, safeFilters, "defaultfilters");

      const activeQueue = client.distube.getQueue(guild.id);
      if (activeQueue?.filters && typeof activeQueue.filters.set === "function") {
        if (safeFilters.length) {
          await activeQueue.filters.set(safeFilters).catch(() => {});
        } else if (typeof activeQueue.filters.clear === "function") {
          await activeQueue.filters.clear().catch(() => {});
        }
      }

      // Caixa desmarcada não é enviada pelo formulário, então ausência significa desligado.
      const stay247 = req.body.stay247 === "on" || req.body.stay247 === "true";
      await setStay247(client, guild.id, stay247).catch((error) => {
        console.error("[dashboard] Falha ao sair do canal ao desligar o modo 24/7:", error?.message || error);
      });

      const safeDjRoles = normalizeSettingsArray(req.body.djroles);
      client.settings.set(guild.id, safeDjRoles, "djroles");

      const safeBotChannels = normalizeSettingsArray(req.body.botchannel);
      client.settings.set(guild.id, safeBotChannels, "botchannel");

      const safeMusicChannels = normalizeSettingsArray(req.body.musicChannels);
      client.settings.set(guild.id, safeMusicChannels, "musicChannels");

      const safeModerationRoles = normalizeSettingsArray(req.body.moderationRoles);
      client.settings.set(guild.id, safeModerationRoles, "moderationRoles");

      const moderationLogEnabled = req.body.moderationLogEnabled === "on" || req.body.moderationLogEnabled === "true";
      const moderationLogType = req.body.moderationLogType === "webhook" ? "webhook" : "channel";
      client.settings.set(guild.id, moderationLogEnabled, "moderationLogEnabled");
      client.settings.set(guild.id, moderationLogType, "moderationLogType");

      const moderationLogChannelId = String(req.body.moderationLogChannelId || "").trim();
      if (moderationLogChannelId) {
        let modLogChannel = guild.channels.cache.get(moderationLogChannelId);
        if (!modLogChannel) {
          try {
            modLogChannel = await guild.channels.fetch(moderationLogChannelId);
          } catch {
            modLogChannel = null;
          }
        }

        const isTextBased = Boolean(modLogChannel && typeof modLogChannel.isTextBased === "function" && modLogChannel.isTextBased());
        const isThread = Boolean(modLogChannel && typeof modLogChannel.isThread === "function" && modLogChannel.isThread());
        const perms = modLogChannel ? modLogChannel.permissionsFor(client.user) : null;
        const hasSendPerms = Boolean(perms && perms.has(["ViewChannel", "SendMessages", "EmbedLinks"]));

        if (isTextBased && !isThread && hasSendPerms) {
          client.settings.set(guild.id, moderationLogChannelId, "moderationLogChannelId");
        }
      } else {
        client.settings.set(guild.id, null, "moderationLogChannelId");
      }

      const moderationLogWebhook = String(req.body.moderationLogWebhook || "").trim();
      if (moderationLogWebhook && moderationLogWebhook.startsWith("https://discord.com/api/webhooks/")) {
        client.settings.set(guild.id, moderationLogWebhook, "moderationLogWebhook");
      } else if (!moderationLogWebhook) {
        client.settings.set(guild.id, null, "moderationLogWebhook");
      }
      const isOn = (value) => value === "on" || value === "true";
      client.settings.set(guild.id, isOn(req.body.appealsEnabled), "appealsEnabled");
      client.settings.set(guild.id, isOn(req.body.welcomeEnabled), "welcomeEnabled");
      const welcomeChannelId = String(req.body.welcomeChannelId || "").trim();
      if (!welcomeChannelId || await findWritableChannel(guild, welcomeChannelId, client.user)) {
        client.settings.set(guild.id, welcomeChannelId || null, "welcomeChannelId");
      }
      if (typeof req.body.welcomeMessage === "string") {
        const welcome = normalizeWelcome({
          title: req.body.welcomeTitle,
          message: req.body.welcomeMessage,
          color: req.body.welcomeColor,
        });
        client.settings.set(guild.id, welcome.title, "welcomeTitle");
        client.settings.set(guild.id, welcome.message, "welcomeMessage");
        client.settings.set(guild.id, welcome.color, "welcomeColor");
      }
      if (typeof req.body.confessionChannel === "string") {
        const requestedChannelId = req.body.confessionChannel.trim();
        if (!requestedChannelId) {
          client.settings.set(guild.id, null, "confessionChannel");
        } else {
          let confessionChannel = guild.channels.cache.get(requestedChannelId);
          if (!confessionChannel) {
            try {
              confessionChannel = await guild.channels.fetch(requestedChannelId);
            } catch {
              confessionChannel = null;
            }
          }

          const isTextBased = Boolean(confessionChannel && typeof confessionChannel.isTextBased === "function" && confessionChannel.isTextBased());
          const isThread = Boolean(confessionChannel && typeof confessionChannel.isThread === "function" && confessionChannel.isThread());
          const perms = confessionChannel ? confessionChannel.permissionsFor(client.user) : null;
          const hasSendPerms = Boolean(perms && perms.has(["ViewChannel", "SendMessages", "EmbedLinks"]));

          if (isTextBased && !isThread && hasSendPerms) {
            client.settings.set(guild.id, requestedChannelId, "confessionChannel");
          }
        }
      }
      // We render template using the absolute path of the template and the merged default data with the additional data provided.
      res.render("settings", {
          auditEntries: await getAuditEntries({ guildId: guild.id }, 20),
          welcomeDefaults: WELCOME_DEFAULTS,
          req: req,
          user: req.isAuthenticated() ? req.user : null,
          guild: client.guilds.cache.get(req.params.guildID),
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
        }
      );
    });

    // Endpoint AJAX para atualização do autoplay
    router.post("/dashboard/:guildID/settings/autoplay", checkAuth, async (req, res) => {
      try {
        const guild = client.guilds.cache.get(req.params.guildID);
        if (!guild) {
          return res.json({ success: false, message: "Servidor não encontrado" });
        }

        let member = guild.members.cache.get(req.user.id);
        if (!member) {
          try {
            member = await guild.members.fetch(req.user.id);
          } catch {
            member = null;
          }
        }
        if (!member || !member.permissions.has(PermissionFlagsBits.ManageGuild)) {
          return res.json({ success: false, message: "Você não tem permissão para isso" });
        }

        const { defaultautoplay } = req.body;

        // Validar o valor
        if (typeof defaultautoplay !== 'boolean') {
          return res.json({ success: false, message: "Valor inválido" });
        }

        // Salvar no banco de dados
        client.settings.set(guild.id, defaultautoplay, "defaultautoplay");

        // Aplicar a fila ativa se existir
        const activeQueue = client.distube.getQueue(guild.id);
        if (activeQueue && typeof activeQueue.toggleAutoplay === 'function') {
          try {
            if (activeQueue.autoplay !== defaultautoplay) {
              await activeQueue.toggleAutoplay();
            }
          } catch (error) {
            console.error('Erro ao atualizar autoplay na fila:', error);
          }
        }

        res.json({
          success: true,
          message: `Reprodução automática ${defaultautoplay ? 'ativada' : 'desativada'} com sucesso.`
        });
      } catch (error) {
        console.error('Erro no endpoint de autoplay:', error);
        res.json({
          success: false,
          message: 'Erro ao salvar configuração.'
        });
      }
    });

    return router;
};
