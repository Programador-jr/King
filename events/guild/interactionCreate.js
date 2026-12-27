const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  StringSelectMenuBuilder,
  ChannelType,
  PermissionFlagsBits
} = require("discord.js");
const { getBotBan, createBotBanEmbed } = require("../../handlers/devUtils");
const { assertTicketAuthorization } = require("../../handlers/ticketAuthorization");
const { getTicketReason } = require("../../handlers/ticketPanelIdentity");
const { handleAppealInteraction } = require("../../handlers/appeals");
const { handleVoteReminderInteraction } = require("../../handlers/voteReminder");
const { handleGuessInteraction } = require("../../handlers/guessSong");
const { recordCommand } = require("../../handlers/usage");
const { createPlayModal, getQuickStartCommand, isPlayButton } = require("../../handlers/quickStart");

module.exports = async (client, interaction) => {
  if (interaction.user?.bot) return;
  const botBan = await getBotBan(interaction.user?.id);
  if (botBan) {
    const payload = {
      embeds: [createBotBanEmbed(client, botBan)],
      flags: 64
    };
    if (interaction.deferred || interaction.replied) {
      await interaction.followUp(payload).catch(() => {});
    } else if (typeof interaction.reply === "function") {
      await interaction.reply(payload).catch(() => {});
    }
    return;
  }

  // Antes do resto porque a apelação pode vir de uma DM, onde não há servidor.
  if (await handleAppealInteraction(client, interaction)) return;
  if (await handleVoteReminderInteraction(client, interaction)) return;
  if (await handleGuessInteraction(client, interaction)) return;

  client.settings.ensure(interaction.guildId, {
    prefix: client.config?.prefix,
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
      mixDefault: "youtube",
      casinoMinBet: 50,
      casinoMaxBet: 250000,
      casinoCooldownSeconds: 5,
      casinoLogChannelId: null,
      casinoSuspiciousBetThreshold: 100000
    });

  // ===============================
  // MODAL SUBMIT (TICKETS COM PERGUNTAS)
  // ===============================
  if (interaction.isModalSubmit() && (interaction.customId.startsWith("ticket-modal:") || interaction.customId.startsWith("ticket_modal_"))) {
    if (!client.ticketHandler) {
      const TicketHandler = require("../../handlers/tickets");
      client.ticketHandler = new TicketHandler(client);
    }

    try {
      if (!interaction.customId.startsWith("ticket-modal:")) {
        return interaction.reply({ content: "Este formulario pertence a um painel antigo. Abra um novo ticket pelo painel.", flags: 64 });
      }
      const [, panelId, rawCategoryId] = interaction.customId.split(":");
      const categoryId = rawCategoryId && rawCategoryId !== "-" ? rawCategoryId : null;
      const panel = client.ticketHandler.getGuildPanels(interaction.guild.id)
        .find((item) => String(item.id || item.panelId) === panelId);
      if (!panel) {
        return interaction.reply({ content: "Painel invalido ou removido. Peca a equipe para reenvia-lo.", flags: 64 });
      }

      const answers = {};
      interaction.fields.fields.forEach((field) => { answers[field.customId] = field.value; });
      const reason = getTicketReason(panel, answers);
      const existingTicket = client.ticketHandler.getUserTicket(interaction.guild.id, interaction.user.id);
      if (existingTicket) {
        return interaction.reply({
          content: `Voce ja tem um ticket aberto: <#${existingTicket.channelId}>`,
          flags: 64,
        });
      }

      const ticketData = await client.ticketHandler.createTicket(
        interaction.guild.id,
        interaction.user.id,
        reason,
        interaction.user.tag
      );
      if (!ticketData) {
        return interaction.reply({ content: "Nao foi possivel criar o ticket.", flags: 64 });
      }

      const ticketChannel = await client.ticketHandler.createTicketChannel(
        interaction.guild,
        ticketData,
        categoryId,
        panel.id || panel.panelId
      );
      if (!ticketChannel) {
        return interaction.reply({ content: "Nao foi possivel criar o canal do ticket.", flags: 64 });
      }

      try {
        await client.ticketHandler.sendOpenLog(interaction.guild.id, ticketData, interaction.guild, interaction.user);
      } catch (logError) {
        console.error("[Ticket Modal Submit] Erro ao enviar log de abertura:", logError);
      }
      const questionLabels = new Map((panel.questions || []).map((question) => [question.id, question.label]));
      const embed = new EmbedBuilder()
        .setColor("#5865F2")
        .setTitle("Ticket criado")
        .setDescription(`Ola ${interaction.user}!\n\nSeu ticket foi criado com sucesso. A equipe respondera assim que possivel.`)
        .addFields(
          { name: "Ticket", value: `#${ticketData.ticketNumber}`, inline: true },
          { name: "Criado por", value: interaction.user.tag, inline: true },
          ...Object.entries(answers).filter(([, answer]) => answer && answer.trim()).map(([id, answer]) => ({
            name: questionLabels.get(id) || id,
            value: answer.length > 1024 ? `${answer.slice(0, 1021)}...` : answer,
            inline: false,
          }))
        )
        .setTimestamp()
        .setFooter({ text: "Atendimento - Suporte" });
      const closeButton = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("close_ticket").setLabel("Fechar Ticket").setStyle(ButtonStyle.Danger)
      );
      await ticketChannel.send({ content: `${interaction.user}`, embeds: [embed], components: [closeButton] });
      await interaction.reply({ content: `Ticket criado com sucesso! <#${ticketChannel.id}>`, flags: 64 });
    } catch (error) {
      console.error("[Ticket Modal Submit] Erro:", error);
      const payload = { content: "Ocorreu um erro ao criar seu ticket.", flags: 64 };
      if (interaction.deferred || interaction.replied) await interaction.followUp(payload).catch(() => {});
      else await interaction.reply(payload).catch(() => {});
    }
    return;
  }

  // ===============================
  // BUTTONS / SELECT MENUS
  // ===============================
  if (interaction.isButton() || interaction.isStringSelectMenu()) {

    // ===============================
    // BOTÕES DE TICKETS
    // ===============================
    if (interaction.customId === "create_ticket" || interaction.customId.startsWith("create_ticket_")
      || interaction.customId.startsWith("ticket-panel:")) {
      if (!client.ticketHandler) {
        const TicketHandler = require("../../handlers/tickets");
        client.ticketHandler = new TicketHandler(client);
      }

      try {
        console.log("[Create Ticket] Botão clicado, verificando ticket existente...");
        
        const existingTicket = client.ticketHandler.getUserTicket(interaction.guild.id, interaction.user.id);
        if (existingTicket) {
          return interaction.reply({
            content: `❌ Você já tem um ticket aberto: <#${existingTicket.channelId}>`,
            flags: 64
          });
        }

        console.log("[Create Ticket] Buscando painel para verificar perguntas...");
        
        const panel = client.ticketHandler.findPanelByButtonId(interaction.guild.id, interaction.customId, interaction.message?.id);
        
        if (!panel) {
          return interaction.reply({
            content: "Este painel de tickets nao e mais valido. Peca a equipe para reenvia-lo.",
            flags: 64,
          });
        }

        console.log("[Create Ticket] Painel encontrado:", panel.panelId);
        console.log("[Create Ticket] Perguntas configuradas:", panel.questions?.length || 0);

        let categoryId = null;
        if (panel.useCategory && panel.categoryId) {
          categoryId = panel.categoryId;
          console.log("[Create Ticket] Usando categoria:", categoryId);
        }

        if (panel.questions && panel.questions.length > 0) {
          console.log("[Create Ticket] Abrindo modal com perguntas...");
          return createTicketModal(interaction, panel.questions, categoryId, panel.id || panel.panelId);
        } else {
          console.log("[Create Ticket] Sem perguntas, criando ticket diretamente...");
          return createTicketDirectly(interaction, client.ticketHandler, "Ticket criado via painel", categoryId, panel.id || panel.panelId);
        }

      } catch (error) {
        console.error("[Create Ticket] Erro:", error);
        await interaction.reply({
          content: "❌ Ocorreu um erro ao criar seu ticket.",
          flags: 64
        });
      }
      return;
    }

    // ===============================
    // BOTÃO DE FECHAR TICKET
    // ===============================
    if (interaction.customId === "close_ticket") {
      if (!client.ticketHandler) {
        const TicketHandler = require("../../handlers/tickets");
        client.ticketHandler = new TicketHandler(client);
      }

      try {
        console.log("[Close Ticket] Botão de fechar clicado...");
        console.log("[Close Ticket] Canal:", interaction.channel.name);
        console.log("[Close Ticket] Usuário:", interaction.user.tag);

        const channelName = interaction.channel.name;
        if (!channelName.startsWith("ticket-") && !channelName.startsWith("closed-")) {
          console.log("[Close Ticket] Erro: Canal não é um ticket");
          return interaction.reply({
            content: "❌ Este não é um canal de ticket.",
            flags: 64
          });
        }

        const ticketNumber = parseInt(channelName.replace(/[^0-9]/g, ""));
        if (!ticketNumber) {
          console.log("[Close Ticket] Erro: Não foi possível extrair número do ticket");
          return interaction.reply({
            content: "❌ Não foi possível identificar o número do ticket.",
            flags: 64
          });
        }

        console.log("[Close Ticket] Número do ticket:", ticketNumber);

        const ticketData = client.ticketHandler.getTicket(interaction.guild.id, ticketNumber);
        if (!ticketData) {
          console.log("[Close Ticket] Erro: Ticket não encontrado no banco");
          return interaction.reply({
            content: "❌ Ticket não encontrado.",
            flags: 64
          });
        }

        console.log("[Close Ticket] Dados do ticket:", {
          userId: ticketData.userId,
          status: ticketData.status,
          createdBy: ticketData.userId
        });

        const isTicketOwner = ticketData.userId === interaction.user.id;
        const hasManageGuildPermission = interaction.member.permissions.has(PermissionFlagsBits.ManageGuild);
        
        console.log("[Close Ticket] Permissões:", {
          isTicketOwner,
          hasManageGuildPermission,
          interactionUserId: interaction.user.id,
          ticketUserId: ticketData.userId
        });
        
        if (!assertTicketAuthorization(client, ticketData, interaction.member, "close")) {
          console.log("[Close Ticket] Erro: Usuário sem permissão");
          return interaction.reply({
            content: "❌ Apenas o dono do ticket ou staff pode fechar o ticket.",
            flags: 64
          });
        }

        // A transcrição pode passar dos 3 segundos que o Discord dá para responder.
        await interaction.deferReply({ flags: 64 });
        const closedTicket = await client.ticketHandler.closeTicket(
          interaction.guild.id,
          ticketNumber,
          interaction.user.id,
          interaction.user.tag
        );

        console.log("[Close Ticket] closeTicket retornou:", closedTicket ? "sucesso" : "falha");

        if (!closedTicket) {
          console.log("[Close Ticket] Erro: closeTicket retornou null");
          return interaction.editReply("❌ Não foi possível fechar o ticket.");
        }

        const duration = closedTicket.closedAt && closedTicket.createdAt 
          ? Math.floor((closedTicket.closedAt - closedTicket.createdAt) / 1000 / 60)
          : 0;
        const durationText = duration > 0 
          ? `${duration} minuto${duration !== 1 ? 's' : ''}`
          : "menos de 1 minuto";

        try {
          await client.ticketHandler.sendCloseLog(interaction.guild.id, closedTicket, interaction.guild, interaction.user);
        } catch (logError) {
          console.error("[Close Ticket] Erro ao enviar log de fechamento:", logError);
        }

        const embed = new EmbedBuilder()
          .setColor("#FF6B6B")
          .setTitle("🔒 Ticket Fechado")
          .setDescription(`Ticket fechado por ${interaction.user.tag}`)
          .addFields(
            { name: "Ticket", value: `#${ticketNumber}`, inline: true },
            { name: "Fechado por", value: interaction.user.tag, inline: true },
            { name: "Duração", value: durationText, inline: true }
          )
          .setTimestamp()
          .setFooter({ text: "Atendimento • Suporte" });

        const actionButtons = new ActionRowBuilder()
          .addComponents(
            new ButtonBuilder()
              .setCustomId("reopen_ticket")
              .setLabel("🔓 Reabrir Ticket")
              .setStyle(ButtonStyle.Success),
            new ButtonBuilder()
              .setCustomId("delete_ticket")
              .setLabel("🗑️ Excluir Ticket")
              .setStyle(ButtonStyle.Danger)
          );

        await interaction.channel.send({ 
          embeds: [embed],
          components: [actionButtons]
        });

        await interaction.editReply("✅ Ticket fechado com sucesso!");

      } catch (error) {
        console.error("[Close Ticket] Erro:", error);
        const content = "❌ Ocorreu um erro ao fechar o ticket.";
        if (interaction.deferred) await interaction.editReply(content);
        else await interaction.reply({ content, flags: 64 });
      }
      return;
    }

    // ===============================
    // REABRIR TICKET
    // ===============================
    if (interaction.customId === "reopen_ticket") {
      if (!client.ticketHandler) {
        const TicketHandler = require("../../handlers/tickets");
        client.ticketHandler = new TicketHandler(client);
      }

      const channelName = interaction.channel.name;
      if (!channelName.startsWith("closed-")) {
        return interaction.reply({
          content: "❌ Este não é um ticket fechado.",
          flags: 64
        });
      }

      const ticketNumber = parseInt(channelName.replace(/[^0-9]/g, ""));
      if (!ticketNumber) {
        return interaction.reply({
          content: "❌ Não foi possível identificar o ticket.",
          flags: 64
        });
      }

      try {
        const ticketData = client.ticketHandler.getTicket(interaction.guild.id, ticketNumber);
        if (!ticketData) {
          return interaction.reply({ content: "Ticket não encontrado.", flags: 64 });
        }
        if (!assertTicketAuthorization(client, ticketData, interaction.member, "reopen")) {
          return interaction.reply({ content: "Você não tem permissão para reabrir este ticket.", flags: 64 });
        }
        const reopenedTicket = await client.ticketHandler.reopenTicket(
          interaction.guild.id,
          ticketNumber,
          interaction.user.id,
          interaction.user.tag
        );
        if (!reopenedTicket) {
          return interaction.reply({ content: "O ticket não está fechado ou não foi possível reabri-lo.", flags: 64 });
        }

        const embed = new EmbedBuilder()
          .setColor("#00D26A")
          .setTitle("🔓 Ticket Reaberto")
          .setDescription(`Este ticket foi reaberto por ${interaction.user.tag}.`)
          .addFields(
            { name: "Ticket", value: `#${ticketNumber}`, inline: true },
            { name: "Reaberto por", value: interaction.user.tag, inline: true }
          )
          .setTimestamp()
          .setFooter({ text: "Atendimento • Suporte" });

        const closeButton = new ActionRowBuilder()
          .addComponents(
            new ButtonBuilder()
              .setCustomId("close_ticket")
              .setLabel("🔒 Fechar Ticket")
              .setStyle(ButtonStyle.Danger)
          );

        await interaction.reply({ 
          embeds: [embed],
          components: [closeButton],
          flags: 64
        });

      } catch (error) {
        console.error("[Reopen Ticket] Erro:", error);
        await interaction.reply({
          content: "❌ Ocorreu um erro ao reabrir o ticket.",
          flags: 64
        });
      }
      return;
    }

    // ===============================
    // DELETAR TICKET
    // ===============================
    if (interaction.customId === "delete_ticket") {
      if (!client.ticketHandler) {
        const TicketHandler = require("../../handlers/tickets");
        client.ticketHandler = new TicketHandler(client);
      }

      const channelName = interaction.channel.name;
      if (!channelName.startsWith("closed-")) {
        return interaction.reply({
          content: "❌ Este não é um ticket fechado.",
          flags: 64
        });
      }

      const ticketNumber = parseInt(channelName.replace(/[^0-9]/g, ""));
      if (!ticketNumber) {
        return interaction.reply({
          content: "❌ Não foi possível identificar o ticket.",
          flags: 64
        });
      }

      try {
        const ticketData = client.ticketHandler.getTicket(interaction.guild.id, ticketNumber);
        if (!ticketData) return interaction.reply({ content: "Ticket não encontrado.", flags: 64 });
        if (!assertTicketAuthorization(client, ticketData, interaction.member, "delete")) {
          return interaction.reply({ content: "Apenas a equipe de suporte pode excluir tickets.", flags: 64 });
        }
        await interaction.deferReply({ flags: 64 });
        const deletedTicket = await client.ticketHandler.deleteTicket(interaction.guild.id, ticketNumber);
        if (!deletedTicket) return interaction.editReply("O ticket não está fechado ou não pôde ser excluído.");
        await interaction.editReply("Ticket excluído com sucesso.");
        return;

      } catch (error) {
        console.error("[Delete Ticket] Erro:", error);
        const response = { content: "Ocorreu um erro ao excluir o ticket.", flags: 64 };
        if (interaction.deferred || interaction.replied) await interaction.editReply(response).catch(() => {});
        else await interaction.reply(response);
      }
      return;
    }

    // ===============================
    // CONFESSION CHANNEL SETUP
    // ===============================
    if (interaction.customId === "setup_confession_channel") {
      if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return interaction.reply({
          content: "❌ Apenas administradores podem configurar.",
          flags: 64
        });
      }

      const channels = interaction.guild.channels.cache
        .filter(c => c.type === ChannelType.GuildText)
        .first(25);

      if (!channels.length) {
        return interaction.reply({
          content: "❌ Nenhum canal de texto encontrado.",
          flags: 64
        });
      }

      const menu = new StringSelectMenuBuilder()
        .setCustomId("select_confession_channel")
        .setPlaceholder("Selecione um canal")
        .addOptions(
          channels.map(c => ({
            label: c.name,
            value: c.id
          }))
        );

      const row = new ActionRowBuilder().addComponents(menu);

      return interaction.reply({
        content: "Escolha o canal de confissões:",
        components: [row],
        flags: 64
      });
    }

    if (interaction.customId === "select_confession_channel") {
      const channelId = interaction.values[0];
      client.settings.set(interaction.guild.id, channelId, "confessionChannel");

      return interaction.update({
        content: `✅ Canal configurado com sucesso: <#${channelId}>`,
        components: []
      });
    }
  }

  // ===============================
  // SLASH COMMANDS
  // ===============================
  if (isPlayButton(interaction)) return interaction.showModal(createPlayModal());

  // Atalhos (/play) e botões da mensagem de chegada seguem as mesmas regras de canal do comando completo.
  const quickStart = getQuickStartCommand(interaction);
  const direct = quickStart || client.slashShortcuts?.get(interaction.commandName);
  const CategoryName = direct?.group || interaction.commandName;

  let prefix = client.settings.get(interaction.guildId, "prefix");

  let command = direct?.command || false;

  try {
    if (!command && interaction.options.getSubcommand()) {
      if (client.slashCommands.has(CategoryName + interaction.options.getSubcommand())) {
        command = client.slashCommands.get(CategoryName + interaction.options.getSubcommand());
      }
    }
  } catch {}

  if (!command) {
    if (client.slashCommands.has("normal" + CategoryName)) {
      command = client.slashCommands.get("normal" + CategoryName);
    } else if (client.slashCommands.has(CategoryName)) {
      command = client.slashCommands.get(CategoryName);
    }
  }

  if (!command) return;

  const musicChannels = client.settings.get(interaction.guildId, "musicChannels") || [];
  // Slash command modules do not declare `category`; their top-level command
  // name identifies the music group (for example `/music play`).
  const isMusicCommand = CategoryName === "music" || command.category === "Musica";

  if (isMusicCommand && musicChannels.length > 0) {
    if (!musicChannels.includes(interaction.channelId) &&
        !interaction.member.permissions.has(PermissionFlagsBits.Administrator)) {
      return interaction.reply({
        flags: 64,
        embeds: [
          new EmbedBuilder()
            .setColor(client.embedColor?.wrong || "#FF0000")
            .setTitle("❌ Este comando só pode ser usado em canais específicos!")
            .setDescription(`Por favor, use em um desses canais:\n> ${musicChannels.map(c => `<#${c}>`).join(", ")}`)
        ]
      });
    }
  }

  let botchannels = client.settings.get(interaction.guildId, "botchannel");
  if (!botchannels || !Array.isArray(botchannels)) botchannels = [];

  if (botchannels.length > 0) {
    if (!botchannels.includes(interaction.channelId) &&
        !interaction.member.permissions.has(PermissionFlagsBits.Administrator)) {
      return interaction.reply({
        flags: 64,
        embeds: [
          new EmbedBuilder()
            .setColor(client.embedColor?.wrong || "#FF0000")
            .setTitle("❌ Você não pode usar esse comando aqui.")
            .setDescription(`Use em:\n> ${botchannels.map(c => `<#${c}>`).join(", ")}`)
        ]
      });
    }
  }

  recordCommand(client, { name: command.name, group: CategoryName, source: quickStart ? "button" : "slash", userId: interaction.user.id, guildId: interaction.guildId });

  try {
    if (command.runSlash) {
      await Promise.resolve(command.runSlash(client, interaction));
    } else {
      await Promise.resolve(command.run(client, interaction));
    }
  } catch (error) {
    console.error("[interactionCreate] Falha ao executar comando:", error);
    const payload = {
      flags: 64,
      embeds: [
        new EmbedBuilder()
          .setColor(client.embedColor?.wrong || "#FF0000")
          .setTitle("Erro ao executar o comando.")
      ]
    };

    if (interaction.deferred || interaction.replied) {
      await interaction.followUp(payload).catch(() => {});
    } else {
      await interaction.reply(payload).catch(() => {});
    }
  }
};

// ===============================
// FUNÇÕES AUXILIARES
// ===============================
async function createTicketModal(interaction, questions, categoryId = null, panelId) {
  const modal = new ModalBuilder()
    .setCustomId(`ticket-modal:${panelId}:${categoryId || "-"}`)
    .setTitle("Abrir Ticket");

  questions.forEach((question, index) => {
    const input = new TextInputBuilder()
      .setCustomId(question.id || `question_${index}`)
      .setLabel(question.label || "Pergunta")
      .setStyle(question.type === "textarea" ? TextInputStyle.Paragraph : TextInputStyle.Short)
      .setPlaceholder(question.placeholder || "")
      .setRequired(question.required !== false)
      .setMaxLength(1000);
    modal.addComponents(new ActionRowBuilder().addComponents(input));
  });
  await interaction.showModal(modal);
}

async function createTicketDirectly(interaction, ticketHandler, reason, categoryId = null, panelId = null) {
  const ticketData = await ticketHandler.createTicket(
    interaction.guild.id,
    interaction.user.id,
    reason,
    interaction.user.tag
  );

  if (!ticketData) {
    return interaction.reply({
      content: "❌ Não foi possível criar o ticket.",
      flags: 64
    });
  }

  const ticketChannel = await ticketHandler.createTicketChannel(
    interaction.guild,
    ticketData,
    categoryId,
    panelId
  );

  if (!ticketChannel) {
    return interaction.reply({
      content: "❌ Não foi possível criar o canal do ticket.",
      flags: 64
    });
  }

  try {
    await ticketHandler.sendOpenLog(interaction.guild.id, ticketData, interaction.guild, interaction.user);
  } catch (logError) {
    console.error("[Create Ticket Directly] Erro ao enviar log de abertura:", logError);
  }

  const embed = new EmbedBuilder()
    .setColor("#5865F2")
    .setTitle("🎫 Ticket Criado")
    .setDescription(`Olá ${interaction.user}!\n\nSeu ticket foi criado com sucesso.\nA equipe irá responder assim que possível.`)
    .addFields(
      { name: "Ticket", value: `#${ticketData.ticketNumber}`, inline: true },
      { name: "Criado por", value: interaction.user.tag, inline: true }
    )
    .setTimestamp()
    .setFooter({ text: "Atendimento • Suporte" });

  const closeButton = new ActionRowBuilder()
    .addComponents(
      new ButtonBuilder()
        .setCustomId("close_ticket")
        .setLabel("🔒 Fechar Ticket")
        .setStyle(ButtonStyle.Danger)
    );

  await ticketChannel.send({
    content: `${interaction.user}`,
    embeds: [embed],
    components: [closeButton]
  });

  await interaction.reply({
    content: `✅ Ticket criado com sucesso! <#${ticketChannel.id}>`,
    flags: 64
  });
}
