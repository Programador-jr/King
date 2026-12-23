const express = require("express");
const { PermissionFlagsBits } = require("discord.js");
const BotConfig = require("../../botconfig/config.json");
const BotFilters = require("../../botconfig/filters.json");
const BotEmojis = require("../../botconfig/emojis.json");
const { YT_MIXES, SPOTIFY_MIXES } = require("../../handlers/customMixes");
const { getBotData } = require("../viewData");

/** Configuracoes do Auto-Mod. */
module.exports = ({ client, websiteInfo, checkAuth, resolveCallbackForRequest }) => {
    const router = express.Router();

    // ===============================
    // AUTOMOD ROUTES
    // ===============================
    router.get("/dashboard/:guildID/automod", checkAuth, async (req, res) => {
      const guild = client.guilds.cache.get(req.params.guildID);
      if (!guild) return res.redirect("/dashboard?error=" + encodeURIComponent("Servidor nÃ£o encontrado"));

      let member = guild.members.cache.get(req.user.id);
      if (!member) {
        try { member = await guild.members.fetch(req.user.id); }
        catch (err) { console.error(err); }
      }
      if (!member) return res.redirect("/dashboard?error=" + encodeURIComponent("NÃ£o foi possÃ­vel obter seus dados"));
      if (!member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return res.redirect("/dashboard?error=" + encodeURIComponent("VocÃª nÃ£o tem permissÃ£o para isso"));
      }

      const settings = client.settings.get(guild.id);

      res.render("automod", {
        req, user: req.isAuthenticated() ? req.user : null, guild, bot: getBotData(client),
        Permissions: PermissionFlagsBits, websiteInfo: websiteInfo, callback: resolveCallbackForRequest(req),
        categories: client.categories, commands: client.commands,
        BotConfig, BotFilters, SPOTIFY_MIXES, YT_MIXES, BotEmojis,
        settings
      });
    });

    router.post("/dashboard/:guildID/automod", checkAuth, async (req, res) => {
      const guild = client.guilds.cache.get(req.params.guildID);
      if (!guild) return res.redirect("/dashboard?error=" + encodeURIComponent("Servidor nÃ£o encontrado"));

      let member = guild.members.cache.get(req.user.id);
      if (!member) {
        try { member = await guild.members.fetch(req.user.id); }
        catch (err) { console.error(err); }
      }
      if (!member) return res.redirect("/dashboard?error=" + encodeURIComponent("NÃ£o foi possÃ­vel obter seus dados"));
      if (!member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return res.redirect("/dashboard?error=" + encodeURIComponent("VocÃª nÃ£o tem permissÃ£o para isso"));
      }

      const {
        automodEnabled, automodLogType, automodLogChannelId, automodLogWebhook,
        automodLogMessage,
        automodMuteRole,
        automodPenalty1, automodPenalty2, automodPenalty3,
        automodBypassRoles,
        automodAntiSpamEnabled, automodAntiSpamMaxMessages, automodAntiSpamMaxSeconds,
        automodAntiLinksEnabled,
        automodAntiInviteEnabled,
        automodAntiWordsEnabled, automodAntiWordsList,
        automodAntiWordsWarnMessage,
        automodAntiNewAccountsEnabled, automodAntiNewAccountsMinDays
      } = req.body;

      client.settings.set(guild.id, !!automodEnabled, "automodEnabled");
      client.settings.set(guild.id, automodLogType === 'webhook' ? 'webhook' : 'channel', "automodLogType");
      client.settings.set(guild.id, automodLogChannelId || null, "automodLogChannelId");
      client.settings.set(guild.id, automodLogWebhook || null, "automodLogWebhook");
      client.settings.set(guild.id, automodLogMessage || '{user} | {type} | {reason}', "automodLogMessage");

      const bypassRoles = Array.isArray(automodBypassRoles) ? automodBypassRoles : automodBypassRoles ? [automodBypassRoles] : [];
      client.settings.set(guild.id, bypassRoles, "automodBypassRoles");

      client.settings.set(guild.id, automodMuteRole || null, "automodMuteRole");
      client.settings.set(guild.id, automodPenalty1 || "none", "automodPenalty1");
      client.settings.set(guild.id, automodPenalty2 || "mute", "automodPenalty2");
      client.settings.set(guild.id, automodPenalty3 || "kick", "automodPenalty3");

      client.settings.set(guild.id, !!automodAntiSpamEnabled, "automodAntiSpamEnabled");
      client.settings.set(guild.id, parseInt(automodAntiSpamMaxMessages) || 5, "automodAntiSpamMaxMessages");
      client.settings.set(guild.id, parseInt(automodAntiSpamMaxSeconds) || 3, "automodAntiSpamMaxSeconds");

      client.settings.set(guild.id, !!automodAntiLinksEnabled, "automodAntiLinksEnabled");

      client.settings.set(guild.id, !!automodAntiInviteEnabled, "automodAntiInviteEnabled");

      client.settings.set(guild.id, !!automodAntiWordsEnabled, "automodAntiWordsEnabled");

      client.settings.set(guild.id, automodAntiWordsWarnMessage || "VocÃª usou palavras proibidas neste servidor.", "automodAntiWordsWarnMessage");

      let wordsList = [];
      if (automodAntiWordsList) {
          if (Array.isArray(automodAntiWordsList)) {
              wordsList = automodAntiWordsList.map(w => String(w).trim()).filter(w => w);
          } else if (typeof automodAntiWordsList === 'string') {
              wordsList = automodAntiWordsList.split(',').map(w => w.trim()).filter(w => w);
          }
      }
      client.settings.set(guild.id, wordsList, "automodAntiWordsList");

      client.settings.set(guild.id, !!automodAntiNewAccountsEnabled, "automodAntiNewAccountsEnabled");
      client.settings.set(guild.id, parseInt(automodAntiNewAccountsMinDays) || 1, "automodAntiNewAccountsMinDays");

      res.redirect("/dashboard/" + guild.id + "/automod?success=" + encodeURIComponent("ConfiguraÃ§Ãµes do Auto-Mod salvas com sucesso!"));
    });

    return router;
};
