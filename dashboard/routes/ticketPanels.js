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
const { buildPanelMessage, withButtonIds, resolveValidatedPanelLogs } = require("../ticketPanelInput");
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
          return res.status(404).json({ ok: false, message: "Servidor não encontrado" });
        }

        if (!userCanManageGuild(req, guildId)) {
          return res.status(403).json({ ok: false, message: "Você não tem permissão" });
        }

        const channel = guild.channels.cache.get(channelId);
        const isTextChannel = channel && (
          channel.type === 0 ||
          channel.type === "GUILD_TEXT" ||
          channel.type === "text" ||
          (typeof channel.isTextBased === "function" && channel.isTextBased())
        );
        if (!isTextChannel) {
          return res.status(400).json({ ok: false, message: "Canal de texto inválido" });
        }

        const embed = new MessageEmbed()
          .setColor("#00BFFF")
          .setTitle(title || "🎫 Central de Tickets")
          .setDescription(description || "Precisa de ajuda? Clique no botão abaixo para criar um ticket.")
          .setFooter({ text: "Sistema de Tickets" });

        const row = new MessageActionRow()
          .addComponents(
            new MessageButton()
              .setCustomId("create_ticket")
              .setLabel(buttonLabel || "🎫 Criar Ticket")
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

        return res.json({ ok: true, message: "Painel publicado." });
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
          return res.status(404).json({ ok: false, message: "Servidor não encontrado" });
        }

        if (!userCanManageGuild(req, guildId)) {
          return res.status(403).json({ ok: false, message: "Você não tem permissão" });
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
            console.log("[Delete Panel] Não foi possível deletar a mensagem:", e.message);
          }

          await client.ticketHandler.deletePanel(guildId, panel.id);
        }

        return res.json({ ok: true, message: "Painel apagado." });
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
          return res.status(404).json({ ok: false, message: "Servidor não encontrado" });
        }

        if (!userCanManageGuild(req, guildId)) {
          return res.status(403).json({ ok: false, message: "Você não tem permissão" });
        }

        const TicketHandler = require("../../handlers/tickets");
        if (!client.ticketHandler) {
          client.ticketHandler = new TicketHandler(client);
        }

        const panels = client.ticketHandler.getGuildPanels(guildId);
        const panel = panels.find(p => p.id === panelId);

        if (!panel) {
          return res.status(404).json({ ok: false, message: "Painel não encontrado" });
        }

        const channel = guild.channels.cache.get(panel.channelId);
        if (!channel) {
          return res.status(400).json({ ok: false, message: "Canal do painel não encontrado" });
        }

        const buttons = withButtonIds(panel.id, panel.buttons);
        const message = await channel.send(buildPanelMessage({ embeds: panel.embeds, buttons }));
        // Guarda a mensagem nova, para apagar o painel remover a certa.
        await client.ticketHandler.updatePanel(guildId, panel.id, { buttons, messageId: message.id });

        return res.json({ ok: true, message: "Painel reenviado." });
      } catch (err) {
        console.error("[Resend Panel] Erro:", err);
        return res.status(500).json({ ok: false, message: "Erro ao reenviar painel: " + err.message });
      }
    });

    // Page para criar painel avançado
    router.get("/dashboard/:guildID/tickets/create", checkAuth, async (req, res) => {
      const guild = client.guilds.cache.get(req.params.guildID);
      if (!guild) return res.redirect("/dashboard?error=" + encodeURIComponent("Servidor não encontrado"));

      let member = guild.members.cache.get(req.user.id);
      if (!member) {
        try { member = await guild.members.fetch(req.user.id); }
        catch (err) { console.error(err); }
      }
      if (!member) return res.redirect("/dashboard?error=" + encodeURIComponent("Não foi possível obter seus dados"));
      if (!member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return res.redirect("/dashboard?error=" + encodeURIComponent("Você não tem permissão para isso"));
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
      if (!guild) return res.redirect("/dashboard?error=" + encodeURIComponent("Servidor não encontrado"));

      let member = guild.members.cache.get(req.user.id);
      if (!member) {
        try { member = await guild.members.fetch(req.user.id); }
        catch (err) { console.error(err); }
      }
      if (!member) return res.redirect("/dashboard?error=" + encodeURIComponent("Não foi possível obter seus dados"));
      if (!member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return res.redirect("/dashboard?error=" + encodeURIComponent("Você não tem permissão para isso"));
      }

      const TicketHandler = require("../../handlers/tickets");
      if (!client.ticketHandler) {
        client.ticketHandler = new TicketHandler(client);
      }

      const panels = client.ticketHandler.getGuildPanels(guild.id);
      const panel = panels.find(p => p.id === req.params.panelId);

      if (!panel) {
        return res.redirect("/dashboard/" + guild.id + "/tickets?error=" + encodeURIComponent("Painel não encontrado"));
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

    // API para criar painel avançado
    router.post("/api/tickets/:guildID/create-panel-advanced", checkApiAuth, async (req, res) => {
      try {
        const guildId = req.params.guildID;
        const { channelId, categoryId, categoryEnabled, embeds, buttons, logs, questions } = req.body;

        const guild = client.guilds.cache.get(guildId);
        if (!guild) {
          return res.status(404).json({ ok: false, message: "Servidor não encontrado" });
        }

        if (!userCanManageGuild(req, guildId)) {
          return res.status(403).json({ ok: false, message: "Você não tem permissão" });
        }

        const channel = guild.channels.cache.get(channelId);
        const isTextChannel = channel && (
          channel.type === 0 ||
          channel.type === "GUILD_TEXT" ||
          channel.type === "text" ||
          (typeof channel.isTextBased === "function" && channel.isTextBased())
        );
        if (!isTextChannel) {
          return res.status(400).json({ ok: false, message: "Canal de texto inválido" });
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

        const panelId = `panel-${Date.now()}`;
        const panelButtons = withButtonIds(panelId, buttons);
        const panelMessage = await channel.send(buildPanelMessage({ embeds, buttons: panelButtons }));

        const TicketHandler = require("../../handlers/tickets");
        if (!client.ticketHandler) {
          client.ticketHandler = new TicketHandler(client);
        }

        await client.ticketHandler.createPanel(guildId, {
          channelId: channelId,
          useCategory,
          categoryId: finalCategoryId,
          logs: resolvedPanelLogs.value,
          messageId: panelMessage.id,
          panelId: panelId,
          embeds: embeds,
          buttons: panelButtons,
          questions: questions || []
        });

        client.settings.ensure(guildId, {
          ticketCategory: null,
          ticketRoles: [],
          ticketWebhook: null
        });

        return res.json({ ok: true, message: "Painel publicado." });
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
          return res.status(404).json({ ok: false, message: "Servidor não encontrado" });
        }

        if (!userCanManageGuild(req, guildId)) {
          return res.status(403).json({ ok: false, message: "Você não tem permissão" });
        }

        const TicketHandler = require("../../handlers/tickets");
        if (!client.ticketHandler) {
          client.ticketHandler = new TicketHandler(client);
        }

        const panels = client.ticketHandler.getGuildPanels(guildId);
        const panelIndex = panels.findIndex(p => p.id === panelId);

        if (panelIndex === -1) {
          return res.status(404).json({ ok: false, message: "Painel não encontrado" });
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
            return res.status(400).json({ ok: false, message: "Canal de texto inválido" });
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
              return res.status(400).json({ ok: false, message: "Categoria inválida" });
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

        const updatedButtons = buttons ? withButtonIds(panelId, buttons) : panels[panelIndex].buttons;
        panels[panelIndex] = {
          ...panels[panelIndex],
          channelId: channelId || panels[panelIndex].channelId,
          useCategory: nextUseCategory,
          categoryId: updatedCategoryId,
          logs: updatedLogs,
          embeds: embeds || panels[panelIndex].embeds,
          buttons: updatedButtons,
          questions: questions || panels[panelIndex].questions,
          updatedAt: Date.now()
        };

        // Usar a função updatePanel do handler para consistência
        await client.ticketHandler.updatePanel(guildId, panelId, {
          channelId: channelId || panels[panelIndex].channelId,
          useCategory: nextUseCategory,
          categoryId: updatedCategoryId,
          logs: updatedLogs,
          embeds: embeds || panels[panelIndex].embeds,
          buttons: updatedButtons,
          questions: questions || panels[panelIndex].questions
        });

        return res.json({ ok: true, message: "Painel salvo. Use Reenviar para atualizar a mensagem no Discord." });
      } catch (err) {
        console.error("[Update Panel] Erro:", err);
        return res.status(500).json({ ok: false, message: "Erro ao atualizar painel: " + err.message });
      }
    });

    return router;
};
