const express = require("express");
const {
  PermissionFlagsBits,
  ButtonStyle,
  EmbedBuilder: MessageEmbed,
  ActionRowBuilder: MessageActionRow,
  ButtonBuilder: MessageButton,
} = require("discord.js");
const BotConfig = require("../../botconfig/config.json");
const BotFilters = require("../../botconfig/filters.json");
const BotEmojis = require("../../botconfig/emojis.json");
const { YT_MIXES, SPOTIFY_MIXES } = require("../../handlers/customMixes");
const { getBotData } = require("../viewData");
const { userCanManageGuild } = require("../accessControl");

const resolveEmbedReturnTo = (guildId, rawInput) => {
  const fallback = `/dashboard/${guildId}/tickets`;
  const raw = String(rawInput || "").trim();
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return fallback;
  if (!raw.startsWith(`/dashboard/${guildId}/tickets`)) return fallback;
  return raw;
};

/** Tickets: visao geral, configuracoes, embed e fechamento. */
module.exports = ({
  client,
  websiteInfo,
  checkAuth,
  checkApiAuth,
  resolveCallbackForRequest,
}) => {
    const router = express.Router();

    // ===============================
    // TICKETS DASHBOARD
    // ===============================
    router.get("/dashboard/:guildID/tickets", checkAuth, async (req, res) => {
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

      client.settings.ensure(guild.id, {
        ticketCategory: null,
        ticketRoles: [],
        ticketWebhook: null,
        ticketPanels: []
      });

      const TicketHandler = require("../../handlers/tickets");
      if (!client.ticketHandler) {
        client.ticketHandler = new TicketHandler(client);
      }

      const tickets = client.ticketHandler.getGuildTickets(guild.id);
      const panels = client.ticketHandler.getGuildPanels(guild.id);
      const history = client.ticketHandler.getHistory(guild.id, 100);

      const ticketLogOpenEnabled = client.settings.get(guild.id, "ticketLogOpenEnabled");
      const ticketLogCloseEnabled = client.settings.get(guild.id, "ticketLogCloseEnabled");
      const ticketLogOpenType = client.settings.get(guild.id, "ticketLogOpenType") || "channel";
      const ticketLogCloseType = client.settings.get(guild.id, "ticketLogCloseType") || "channel";
      const ticketLogOpenChannel = client.settings.get(guild.id, "ticketLogOpenChannel");
      const ticketLogCloseChannel = client.settings.get(guild.id, "ticketLogCloseChannel");
      const ticketLogOpenWebhook = client.settings.get(guild.id, "ticketLogOpenWebhook");
      const ticketLogCloseWebhook = client.settings.get(guild.id, "ticketLogCloseWebhook");
      const settingsSaved = req.query.success === "settings";

      res.render("tickets", {
        req: req,
        user: req.isAuthenticated() ? req.user : null,
        guild: guild,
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
        openTickets: tickets.open || [],
        closedTickets: tickets.closed || [],
        totalTickets: tickets.total || 0,
        panels: panels || [],
        ticketHistory: history || [],
        ticketRoles: client.settings.get(guild.id, "ticketRoles") || [],
        guildRoles: guild.roles.cache.filter(r => !r.managed).sort((a, b) => b.rawPosition - a.rawPosition).map(r => ({ id: r.id, name: r.name, color: r.color })),
        ticketLogOpenEnabled: ticketLogOpenEnabled || false,
        ticketLogCloseEnabled: ticketLogCloseEnabled || false,
        ticketLogOpenType: ticketLogOpenType,
        ticketLogCloseType: ticketLogCloseType,
        ticketLogOpenChannel: ticketLogOpenChannel || "",
        ticketLogCloseChannel: ticketLogCloseChannel || "",
        ticketLogOpenWebhook: ticketLogOpenWebhook || "",
        ticketLogCloseWebhook: ticketLogCloseWebhook || "",
        settingsSaved: settingsSaved
      });
    });

    router.post("/dashboard/:guildID/tickets/settings", checkAuth, async (req, res) => {
      const guild = client.guilds.cache.get(req.params.guildID);
      if (!guild) return res.redirect("/dashboard?error=" + encodeURIComponent("Servidor nÃ£o encontrado"));

      let member = guild.members.cache.get(req.user.id);
      if (!member) {
        try { member = await guild.members.fetch(req.user.id); } catch (err) { console.error(err); }
      }
      if (!member) return res.redirect("/dashboard?error=" + encodeURIComponent("NÃ£o foi possÃ­vel obter seus dados"));
      if (!member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return res.redirect("/dashboard?error=" + encodeURIComponent("VocÃª nÃ£o tem permissÃ£o para isso"));
      }

      const supportRoles = req.body.ticketRoles;
      if (Array.isArray(supportRoles)) {
        client.settings.set(guild.id, supportRoles, "ticketRoles");
      } else if (supportRoles) {
        client.settings.set(guild.id, [supportRoles], "ticketRoles");
      } else {
        client.settings.set(guild.id, [], "ticketRoles");
      }

      client.settings.set(guild.id, !!req.body.ticketLogOpenEnabled, "ticketLogOpenEnabled");
      client.settings.set(guild.id, !!req.body.ticketLogCloseEnabled, "ticketLogCloseEnabled");
      client.settings.set(guild.id, (req.body.ticketLogOpenType === "webhook") ? "webhook" : "channel", "ticketLogOpenType");
      client.settings.set(guild.id, (req.body.ticketLogCloseType === "webhook") ? "webhook" : "channel", "ticketLogCloseType");

      const openChannel = String(req.body.ticketLogOpenChannel || "").trim();
      const closeChannel = String(req.body.ticketLogCloseChannel || "").trim();
      const openWebhook = String(req.body.ticketLogOpenWebhook || "").trim();
      const closeWebhook = String(req.body.ticketLogCloseWebhook || "").trim();

      if (openChannel) {
        let ch = guild.channels.cache.get(openChannel);
        if (!ch) {
          try { ch = await guild.channels.fetch(openChannel); } catch (e) {}
        }
        if (ch && typeof ch.isTextBased === "function" && ch.isTextBased()) {
          client.settings.set(guild.id, openChannel, "ticketLogOpenChannel");
        }
      } else {
        client.settings.set(guild.id, null, "ticketLogOpenChannel");
      }
      if (closeChannel) {
        let ch = guild.channels.cache.get(closeChannel);
        if (!ch) {
          try { ch = await guild.channels.fetch(closeChannel); } catch (e) {}
        }
        if (ch && typeof ch.isTextBased === "function" && ch.isTextBased()) {
          client.settings.set(guild.id, closeChannel, "ticketLogCloseChannel");
        }
      } else {
        client.settings.set(guild.id, null, "ticketLogCloseChannel");
      }
      if (openWebhook && openWebhook.startsWith("https://discord.com/api/webhooks/")) {
        client.settings.set(guild.id, openWebhook, "ticketLogOpenWebhook");
      } else if (!openWebhook) {
        client.settings.set(guild.id, null, "ticketLogOpenWebhook");
      }
      if (closeWebhook && closeWebhook.startsWith("https://discord.com/api/webhooks/")) {
        client.settings.set(guild.id, closeWebhook, "ticketLogCloseWebhook");
      } else if (!closeWebhook) {
        client.settings.set(guild.id, null, "ticketLogCloseWebhook");
      }

      return res.redirect("/dashboard/" + guild.id + "/tickets?success=settings");
    });

    // Embed Editor Page
    router.get("/dashboard/:guildID/tickets/embed", checkAuth, async (req, res) => {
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

      const welcomeEmbed = client.settings.get(guild.id, "ticketWelcomeEmbed") || null;
      const closeEmbed = client.settings.get(guild.id, "ticketCloseEmbed") || null;
      const returnTo = resolveEmbedReturnTo(guild.id, req.query.returnTo || req?.session?.ticketEmbedReturnTo);
      if (req?.session) req.session.ticketEmbedReturnTo = returnTo;

      res.render("tickets-embed", {
        req: req,
        user: req.isAuthenticated() ? req.user : null,
        guild: guild,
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
        returnTo: returnTo,
        welcomeEmbed: welcomeEmbed,
        closeEmbed: closeEmbed
      });
    });

    router.post("/dashboard/:guildID/tickets/embed", checkAuth, async (req, res) => {
      const guild = client.guilds.cache.get(req.params.guildID);
      if (!guild) return res.redirect("/dashboard?error=" + encodeURIComponent("Servidor nÃ£o encontrado"));
      const returnTo = resolveEmbedReturnTo(guild.id, req.body.returnTo || req.query.returnTo || req?.session?.ticketEmbedReturnTo);
      if (req?.session) req.session.ticketEmbedReturnTo = returnTo;

      let member = guild.members.cache.get(req.user.id);
      if (!member) {
        try { member = await guild.members.fetch(req.user.id); }
        catch (err) { console.error(err); }
      }
      if (!member) return res.redirect("/dashboard?error=" + encodeURIComponent("NÃ£o foi possÃ­vel obter seus dados"));
      if (!member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return res.redirect("/dashboard?error=" + encodeURIComponent("VocÃª nÃ£o tem permissÃ£o para isso"));
      }

      try {
        if (req.body.welcomeEmbed) {
          const welcomeData = JSON.parse(req.body.welcomeEmbed);
          client.settings.set(guild.id, welcomeData, "ticketWelcomeEmbed");
        }

        if (req.body.closeEmbed) {
          const closeData = JSON.parse(req.body.closeEmbed);
          client.settings.set(guild.id, closeData, "ticketCloseEmbed");
        }

        res.redirect(`/dashboard/${guild.id}/tickets/embed?success=` + encodeURIComponent("Embed salva com sucesso!") + `&returnTo=${encodeURIComponent(returnTo)}`);
      } catch (err) {
        console.error("[Embed] Erro ao salvar embed:", err);
        res.redirect(`/dashboard/${guild.id}/tickets/embed?error=` + encodeURIComponent("Erro ao salvar embed") + `&returnTo=${encodeURIComponent(returnTo)}`);
      }
    });

    router.get("/tickets/:guildID/:ticketNumber", checkAuth, async (req, res) => {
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

      const ticketNumber = parseInt(req.params.ticketNumber);
      if (!ticketNumber) return res.redirect("/dashboard?error=" + encodeURIComponent("Ticket invÃ¡lido"));

      const TicketHandler = require("../../handlers/tickets");
      if (!client.ticketHandler) {
        client.ticketHandler = new TicketHandler(client);
      }

      const ticket = client.ticketHandler.getTicket(guild.id, ticketNumber);
      if (!ticket) return res.redirect(`/dashboard/${guild.id}/tickets?error=` + encodeURIComponent("Ticket nÃ£o encontrado"));

      res.render("ticket-view", {
        req: req,
        user: req.isAuthenticated() ? req.user : null,
        guild: guild,
        bot: getBotData(client),
        Permissions: PermissionFlagsBits,
        websiteInfo: websiteInfo,
        ticket: ticket
      });
    });

    // API para gerenciar tickets
    router.post("/api/tickets/:guildID/:ticketNumber/close", checkApiAuth, async (req, res) => {
      try {
        const guildId = req.params.guildID;
        const ticketNumber = parseInt(req.params.ticketNumber);

        const guild = client.guilds.cache.get(guildId);
        if (!guild) {
          return res.status(404).json({ ok: false, message: "Servidor nÃ£o encontrado" });
        }

        if (!userCanManageGuild(req, guildId)) {
          return res.status(403).json({ ok: false, message: "VocÃª nÃ£o tem permissÃ£o" });
        }

        const TicketHandler = require("../../handlers/tickets");
        if (!client.ticketHandler) {
          client.ticketHandler = new TicketHandler(client);
        }

        const closedTicket = await client.ticketHandler.closeTicket(guildId, ticketNumber, req.user.id, req.user.tag);

        await client.ticketHandler.sendCloseLog(guildId, closedTicket, guild, req.user);

        return res.json({ ok: true, message: "Ticket fechado com sucesso" });
      } catch (err) {
        console.error(err);
        return res.status(500).json({ ok: false, message: "Erro ao fechar ticket" });
      }
    });

    router.post("/api/tickets/:guildID/:ticketNumber/reopen", checkApiAuth, async (req, res) => {
      try {
        const guildId = req.params.guildID;
        const ticketNumber = parseInt(req.params.ticketNumber);

        const guild = client.guilds.cache.get(guildId);
        if (!guild) {
          return res.status(404).json({ ok: false, message: "Servidor nÃ£o encontrado" });
        }

        if (!userCanManageGuild(req, guildId)) {
          return res.status(403).json({ ok: false, message: "VocÃª nÃ£o tem permissÃ£o" });
        }

        const TicketHandler = require("../../handlers/tickets");
        if (!client.ticketHandler) {
          client.ticketHandler = new TicketHandler(client);
        }

        await client.ticketHandler.reopenTicket(guildId, ticketNumber);

        return res.json({ ok: true, message: "Ticket reaberto com sucesso" });
      } catch (err) {
        console.error(err);
        return res.status(500).json({ ok: false, message: "Erro ao reopen ticket" });
      }
    });

    // API para fechar ticket
    router.post("/api/tickets/:guildID/close", checkApiAuth, async (req, res) => {
      try {
        const guildId = req.params.guildID;
        const { ticketNumber } = req.body;

        const guild = client.guilds.cache.get(guildId);
        if (!guild) {
          return res.status(404).json({ ok: false, message: "Servidor nÃ£o encontrado" });
        }

        if (!userCanManageGuild(req, guildId)) {
          return res.status(403).json({ ok: false, message: "VocÃª nÃ£o tem permissÃ£o" });
        }

        const TicketHandler = require("../../handlers/tickets");
        if (!client.ticketHandler) {
          client.ticketHandler = new TicketHandler(client);
        }

        const ticket = client.ticketHandler.getTicket(guildId, ticketNumber);
        if (!ticket) {
          return res.status(404).json({ ok: false, message: "Ticket nÃ£o encontrado" });
        }

        if (ticket.status === "closed") {
          return res.status(400).json({ ok: false, message: "Ticket jÃ¡ estÃ¡ fechado" });
        }

        const closedTicket = await client.ticketHandler.closeTicket(
          guildId,
          ticketNumber,
          req.user.id,
          req.user.tag
        );

        await client.ticketHandler.sendCloseLog(guildId, closedTicket, guild, req.user);

        const channel = guild.channels.cache.get(ticket.channelId);
        if (channel) {
          await channel.setName(`closed-${ticketNumber}`);

          const customCloseEmbed = client.settings.get(guild.id, "ticketCloseEmbed");
          let embed;

          if (customCloseEmbed) {
            embed = new MessageEmbed();
            if (customCloseEmbed.color) embed.setColor(customCloseEmbed.color);
            if (customCloseEmbed.title) embed.setTitle(customCloseEmbed.title);
            if (customCloseEmbed.description) embed.setDescription(
              customCloseEmbed.description
                .replace(/{user}/g, `<@${ticket.userId}>`)
                .replace(/{username}/g, ticket.userTag || "Unknown")
                .replace(/{ticket}/g, `#${ticketNumber}`)
                .replace(/{usertag}/g, ticket.userTag || "Unknown")
                .replace(/{closer}/g, req.user.tag)
            );
            if (customCloseEmbed.footer?.text) embed.setFooter({ text: customCloseEmbed.footer.text, ...(customCloseEmbed.footer.icon_url ? { iconURL: customCloseEmbed.footer.icon_url } : {}) });
            if (customCloseEmbed.image) embed.setImage(customCloseEmbed.image);
            if (customCloseEmbed.thumbnail) embed.setThumbnail(customCloseEmbed.thumbnail);
            if (customCloseEmbed.author?.name) embed.setAuthor({ name: customCloseEmbed.author.name, ...(customCloseEmbed.author.url ? { url: customCloseEmbed.author.url } : {}), ...(customCloseEmbed.author.icon_url ? { iconURL: customCloseEmbed.author.icon_url } : {}) });
            embed.addFields(
              ...(customCloseEmbed.fields || []).filter((field) => field.name).map((field) => ({
                name: field.name,
                value: field.value || '\u200b',
                inline: Boolean(field.inline),
              })),
              { name: "Ticket", value: `#${ticketNumber}`, inline: true },
              { name: "Fechado por", value: req.user.tag, inline: true },
            );
            embed.setTimestamp();
          } else {
            embed = new MessageEmbed()
              .setColor("#ed4245")
              .setTitle("ðŸŽ« Ticket Fechado")
              .setDescription(`Ticket fechado por ${req.user.tag}.`)
              .addFields({ name: "Ticket", value: `#${ticketNumber}`, inline: true })
              .setTimestamp();
          }

          await channel.send({ embeds: [embed] });

          const row = new MessageActionRow()
            .addComponents(
              new MessageButton()
                .setCustomId("reopen_ticket")
                .setLabel("ðŸ”“ Reabrir")
                .setStyle(ButtonStyle.Secondary),
              new MessageButton()
                .setCustomId("delete_ticket")
                .setLabel("ðŸ—‘ï¸ Deletar")
                .setStyle(ButtonStyle.Danger)
            );

          await channel.send({
            content: "Ticket fechado. Escolha uma opÃ§Ã£o:",
            components: [row]
          });
        }

        return res.json({ ok: true, message: "Ticket fechado com sucesso" });
      } catch (err) {
        console.error("[Close Ticket API] Erro:", err);
        return res.status(500).json({ ok: false, message: "Erro ao fechar ticket: " + err.message });
      }
    });

    return router;
};
