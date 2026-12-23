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
const { resolveDashboardButtonStyle, resolveValidatedPanelLogs } = require("../ticketPanelInput");
const { userCanManageGuild } = require("../accessControl");

/** Criacao, edicao e envio dos paineis de ticket. */
module.exports = ({
  client,
  websiteInfo,
  checkAuth,
  checkApiAuth,
  resolveCallbackForRequest,
}) => {
    const router = express.Router();

    // API para criar painel de tickets
    router.post("/api/tickets/:guildID/create-panel", checkApiAuth, async (req, res) => {
      try {
        const guildId = req.params.guildID;
        const { channelId, title, description, buttonLabel } = req.body;

        const guild = client.guilds.cache.get(guildId);
        if (!guild) {
          return res.status(404).json({ ok: false, message: "Servidor nÃ£o encontrado" });
        }

        if (!userCanManageGuild(req, guildId)) {
          return res.status(403).json({ ok: false, message: "VocÃª nÃ£o tem permissÃ£o" });
        }

        const channel = guild.channels.cache.get(channelId);
        const isTextChannel = channel && (
          channel.type === 0 ||
          channel.type === "GUILD_TEXT" ||
          channel.type === "text" ||
          (typeof channel.isTextBased === "function" && channel.isTextBased())
        );
        if (!isTextChannel) {
          return res.status(400).json({ ok: false, message: "Canal de texto invÃ¡lido" });
        }

        const embed = new MessageEmbed()
          .setColor("#00BFFF")
          .setTitle(title || "ðŸŽ« Central de Tickets")
          .setDescription(description || "Precisa de ajuda? Clique no botÃ£o abaixo para criar um ticket.")
          .setFooter({ text: "Sistema de Tickets" });

        const row = new MessageActionRow()
          .addComponents(
            new MessageButton()
              .setCustomId("create_ticket")
              .setLabel(buttonLabel || "ðŸŽ« Criar Ticket")
              .setStyle(ButtonStyle.Primary)
          );

        const panelMessage = await channel.send({
          embeds: [embed],
          components: [row]
        });

        const TicketHandler = require("../../handlers/tickets");
        if (!client.ticketHandler) {
          client.ticketHandler = new TicketHandler(client);
        }

        await client.ticketHandler.createPanel(guildId, {
          channelId: channelId,
          messageId: panelMessage.id,
          title: title,
          description: description,
          buttonLabel: buttonLabel
        });

        return res.json({ ok: true, message: "Painel criado com sucesso" });
      } catch (err) {
        console.error("[Create Panel] Erro:", err);
        return res.status(500).json({ ok: false, message: "Erro ao criar painel" });
      }
    });

    // API para excluir painel de tickets
    router.post("/api/tickets/:guildID/delete-panel", checkApiAuth, async (req, res) => {
      try {
        const guildId = req.params.guildID;
        const { panelId } = req.body;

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

        const panels = client.ticketHandler.getGuildPanels(guildId);
        const panel = panels.find(p => p.id === panelId);

        if (panel) {
          try {
            const channel = guild.channels.cache.get(panel.channelId);
            if (channel) {
              const message = await channel.messages.fetch(panel.messageId).catch(() => null);
              if (message) {
                await message.delete();
              }
            }
          } catch (e) {
            console.log("[Delete Panel] NÃ£o foi possÃ­vel deletar a mensagem:", e.message);
          }

          await client.ticketHandler.deletePanel(guildId, panel.id);
        }

        return res.json({ ok: true, message: "Painel excluÃ­do com sucesso" });
      } catch (err) {
        console.error("[Delete Panel] Erro:", err);
        return res.status(500).json({ ok: false, message: "Erro ao excluir painel" });
      }
    });

    // API para reenviar painel
    router.post("/api/tickets/:guildID/resend-panel", checkApiAuth, async (req, res) => {
      try {
        const guildId = req.params.guildID;
        const { panelId } = req.body;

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

        const panels = client.ticketHandler.getGuildPanels(guildId);
        const panel = panels.find(p => p.id === panelId);

        if (!panel) {
          return res.status(404).json({ ok: false, message: "Painel nÃ£o encontrado" });
        }

        const channel = guild.channels.cache.get(panel.channelId);
        if (!channel) {
          return res.status(400).json({ ok: false, message: "Canal do painel nÃ£o encontrado" });
        }

        const discordEmbeds = (panel.embeds || []).map(embed => {
          const e = new MessageEmbed();
          if (embed.color) e.setColor(embed.color);
          if (embed.title) e.setTitle(embed.title);
          if (embed.description) e.setDescription(embed.description);
          if (embed.url) e.setURL(embed.url);
          if (embed.image) e.setImage(embed.image);
          if (embed.thumbnail) e.setThumbnail(embed.thumbnail);
          if (embed.author?.name) {
            e.setAuthor({
              name: embed.author.name,
              ...(embed.author.url ? { url: embed.author.url } : {}),
              ...(embed.author.icon_url ? { iconURL: embed.author.icon_url } : {})
            });
          }
          if (embed.footer?.text) {
            e.setFooter({
              text: embed.footer.text,
              ...(embed.footer.icon_url ? { iconURL: embed.footer.icon_url } : {})
            });
          }
          return e;
        });

        const rows = [];
        const buttonRow = new MessageActionRow();

        (panel.buttons || []).forEach(btn => {
          const button = new MessageButton()
            .setCustomId(btn.customId || 'create_ticket')
            .setLabel(btn.label || 'Criar Ticket')
            .setStyle(resolveDashboardButtonStyle(btn.style));
          if (btn.emoji) button.setEmoji(btn.emoji);
          buttonRow.addComponents(button);
        });

        if (buttonRow.components.length > 0) {
          rows.push(buttonRow);
        }

        await channel.send({
          embeds: discordEmbeds,
          components: rows
        });

        return res.json({ ok: true, message: "Painel reenviado com sucesso" });
      } catch (err) {
        console.error("[Resend Panel] Erro:", err);
        return res.status(500).json({ ok: false, message: "Erro ao reenviar painel: " + err.message });
      }
    });

    // Page para criar painel avanÃ§ado
    router.get("/dashboard/:guildID/tickets/create", checkAuth, async (req, res) => {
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

      res.render("create-panel", {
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
        editPanel: null
      });
    });

    // Page para editar painel
    router.get("/dashboard/:guildID/tickets/edit/:panelId", checkAuth, async (req, res) => {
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

      const TicketHandler = require("../../handlers/tickets");
      if (!client.ticketHandler) {
        client.ticketHandler = new TicketHandler(client);
      }

      const panels = client.ticketHandler.getGuildPanels(guild.id);
      const panel = panels.find(p => p.id === req.params.panelId);

      if (!panel) {
        return res.redirect("/dashboard/" + guild.id + "/tickets?error=" + encodeURIComponent("Painel nÃ£o encontrado"));
      }

      res.render("create-panel", {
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
        editPanel: panel
      });
    });

    // API para criar painel avanÃ§ado
    router.post("/api/tickets/:guildID/create-panel-advanced", checkApiAuth, async (req, res) => {
      try {
        const guildId = req.params.guildID;
        const { channelId, categoryId, categoryEnabled, embeds, buttons, logs, questions } = req.body;

        const guild = client.guilds.cache.get(guildId);
        if (!guild) {
          return res.status(404).json({ ok: false, message: "Servidor nÃ£o encontrado" });
        }

        if (!userCanManageGuild(req, guildId)) {
          return res.status(403).json({ ok: false, message: "VocÃª nÃ£o tem permissÃ£o" });
        }

        const channel = guild.channels.cache.get(channelId);
        const isTextChannel = channel && (
          channel.type === 0 ||
          channel.type === "GUILD_TEXT" ||
          channel.type === "text" ||
          (typeof channel.isTextBased === "function" && channel.isTextBased())
        );
        if (!isTextChannel) {
          return res.status(400).json({ ok: false, message: "Canal de texto invÃ¡lido" });
        }

        const useCategory = Boolean(categoryEnabled);
        let finalCategoryId = useCategory ? categoryId : null;
        if (finalCategoryId === "" || finalCategoryId === undefined) {
          finalCategoryId = null;
        }
        if (finalCategoryId) {
          const category = guild.channels.cache.get(finalCategoryId);
          const isCategory = category && (
            category.type === 4 ||
            category.type === "GUILD_CATEGORY" ||
            category.type === "category"
          );
          if (!isCategory) {
            finalCategoryId = null;
          }
        }

        const resolvedPanelLogs = await resolveValidatedPanelLogs(guild, logs);
        if (!resolvedPanelLogs.ok) {
          return res.status(400).json({ ok: false, message: resolvedPanelLogs.message });
        }

        const discordEmbeds = embeds.map(embed => {
          const e = new MessageEmbed();
          if (embed.color) e.setColor(embed.color);
          if (embed.title) e.setTitle(embed.title);
          if (embed.description) e.setDescription(embed.description);
          if (embed.url) e.setURL(embed.url);
          if (embed.image) e.setImage(embed.image);
          if (embed.thumbnail) e.setThumbnail(embed.thumbnail);
          if (embed.author?.name) {
            e.setAuthor({
              name: embed.author.name,
              ...(embed.author.url ? { url: embed.author.url } : {}),
              ...(embed.author.icon_url ? { iconURL: embed.author.icon_url } : {})
            });
          }
          if (embed.footer?.text) {
            e.setFooter({
              text: embed.footer.text,
              ...(embed.footer.icon_url ? { iconURL: embed.footer.icon_url } : {})
            });
          }
          return e;
        });

        const panelId = `panel-${Date.now()}`;

        const rows = [];
        const buttonRow = new MessageActionRow();

        buttons.forEach(btn => {
          const customId = btn.customId && btn.customId !== 'create_ticket'
            ? btn.customId
            : `create_ticket_${panelId}`;
          const button = new MessageButton()
            .setCustomId(customId)
            .setLabel(btn.label || 'Criar Ticket')
            .setStyle(resolveDashboardButtonStyle(btn.style));
          if (btn.emoji) button.setEmoji(btn.emoji);
          buttonRow.addComponents(button);
        });

        if (buttonRow.components.length > 0) {
          rows.push(buttonRow);
        }

        const panelMessage = await channel.send({
          embeds: discordEmbeds,
          components: rows
        });

        const TicketHandler = require("../../handlers/tickets");
        if (!client.ticketHandler) {
          client.ticketHandler = new TicketHandler(client);
        }

        const updatedButtons = buttons.map(btn => ({
          ...btn,
          customId: btn.customId && btn.customId !== 'create_ticket'
            ? btn.customId
            : `create_ticket_${panelId}`
        }));

        await client.ticketHandler.createPanel(guildId, {
          channelId: channelId,
          useCategory,
          categoryId: finalCategoryId,
          logs: resolvedPanelLogs.value,
          messageId: panelMessage.id,
          panelId: panelId,
          embeds: embeds,
          buttons: updatedButtons,
          questions: questions || []
        });

        client.settings.ensure(guildId, {
          ticketCategory: null,
          ticketRoles: [],
          ticketWebhook: null
        });

        return res.json({ ok: true, message: "Painel criado com sucesso" });
      } catch (err) {
        console.error("[Create Panel Advanced] Erro:", err);
        return res.status(500).json({ ok: false, message: "Erro ao criar painel: " + err.message });
      }
    });

    // API para atualizar painel
    router.post("/api/tickets/:guildID/update-panel", checkApiAuth, async (req, res) => {
      try {
        const guildId = req.params.guildID;
        const { panelId, channelId, categoryId, categoryEnabled, embeds, buttons, logs, questions } = req.body;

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

        const panels = client.ticketHandler.getGuildPanels(guildId);
        const panelIndex = panels.findIndex(p => p.id === panelId);

        if (panelIndex === -1) {
          return res.status(404).json({ ok: false, message: "Painel nÃ£o encontrado" });
        }

        if (channelId) {
          const targetChannel = guild.channels.cache.get(channelId);
          const isTextChannel = targetChannel && (
            targetChannel.type === 0 ||
            targetChannel.type === "GUILD_TEXT" ||
            targetChannel.type === "text" ||
            (typeof targetChannel.isTextBased === "function" && targetChannel.isTextBased())
          );
          if (!isTextChannel) {
            return res.status(400).json({ ok: false, message: "Canal de texto invÃ¡lido" });
          }
        }

        const hasCategoryToggle = categoryEnabled !== undefined;
        const nextUseCategory = hasCategoryToggle ? Boolean(categoryEnabled) : Boolean(panels[panelIndex].useCategory);

        let updatedCategoryId = panels[panelIndex].categoryId;
        if (!nextUseCategory) {
          updatedCategoryId = null;
        } else if (categoryId !== undefined) {
          if (categoryId === null || categoryId === "") {
            updatedCategoryId = null;
          } else {
            const category = guild.channels.cache.get(categoryId);
            const isCategory = category && (
              category.type === 4 ||
              category.type === "GUILD_CATEGORY" ||
              category.type === "category"
            );
            if (!isCategory) {
              return res.status(400).json({ ok: false, message: "Categoria invÃ¡lida" });
            }
            updatedCategoryId = categoryId;
          }
        }

        let updatedLogs = panels[panelIndex].logs;
        if (logs !== undefined) {
          const resolvedPanelLogs = await resolveValidatedPanelLogs(guild, logs);
          if (!resolvedPanelLogs.ok) {
            return res.status(400).json({ ok: false, message: resolvedPanelLogs.message });
          }
          updatedLogs = resolvedPanelLogs.value;
        }

        panels[panelIndex] = {
          ...panels[panelIndex],
          channelId: channelId || panels[panelIndex].channelId,
          useCategory: nextUseCategory,
          categoryId: updatedCategoryId,
          logs: updatedLogs,
          embeds: embeds || panels[panelIndex].embeds,
          buttons: buttons || panels[panelIndex].buttons,
          questions: questions || panels[panelIndex].questions,
          updatedAt: Date.now()
        };

        // Usar a funÃ§Ã£o updatePanel do handler para consistÃªncia
        await client.ticketHandler.updatePanel(guildId, panelId, {
          channelId: channelId || panels[panelIndex].channelId,
          useCategory: nextUseCategory,
          categoryId: updatedCategoryId,
          logs: updatedLogs,
          embeds: embeds || panels[panelIndex].embeds,
          buttons: buttons || panels[panelIndex].buttons,
          questions: questions || panels[panelIndex].questions
        });

        return res.json({ ok: true, message: "Painel atualizado com sucesso" });
      } catch (err) {
        console.error("[Update Panel] Erro:", err);
        return res.status(500).json({ ok: false, message: "Erro ao atualizar painel: " + err.message });
      }
    });

    return router;
};
