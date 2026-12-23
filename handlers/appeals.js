/** Apelação de punições: formulário, ticket vinculado ao caso e decisão da equipe. */
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require("discord.js");
const Warnings = require("../databases/warnings");
const store = require("./caseStore");
const { formatDuration, hasModerationPermission, sendModerationLog } = require("./moderationUtils");
const { appealsEnabled } = require("./punishments");

const EPHEMERAL = 64;
const UNKNOWN_BAN = 10026;
const parseId = (customId, prefix) => {
  const [name, guildId, number] = String(customId || "").split(":");
  return name === prefix && Number(number) > 0 ? { guildId, number: Number(number) } : null;
};

/** Motivo pelo qual a pessoa não pode apelar, ou null quando pode. */
async function findAppealProblem(client, guildId, number, userId) {
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return "Não estou mais neste servidor.";
  if (!appealsEnabled(client, guildId)) return "Este servidor não aceita apelações pelo bot.";
  const record = await store.getCase(guildId, number);
  if (!record || record.userId !== userId) return "Não encontrei este caso entre os seus.";
  if (record.revokedAt) return "Esta punição já foi revogada.";
  if (record.appeal) return "Este caso já foi apelado. Cada caso aceita uma apelação.";
  return null;
}

async function showAppealForm(client, interaction, guildId, number) {
  const problem = await findAppealProblem(client, guildId, number, interaction.user.id);
  if (problem) return interaction.reply({ content: problem, flags: EPHEMERAL });
  const input = new TextInputBuilder()
    .setCustomId("text")
    .setLabel("Por que a punição deve ser revista?")
    .setStyle(TextInputStyle.Paragraph)
    .setMinLength(10)
    .setMaxLength(1000);
  return interaction.showModal(new ModalBuilder()
    .setCustomId(`appeal-modal:${guildId}:${number}`)
    .setTitle(`Apelar do caso #${number}`)
    .addComponents(new ActionRowBuilder().addComponents(input)));
}

function appealMessage(record, user, isMember) {
  const embed = new EmbedBuilder()
    .setColor("#5865F2")
    .setTitle(`Apelação do caso #${record.number}`)
    .setDescription(record.appeal.text)
    .addFields(
      { name: "Usuário", value: `${user.tag} (<@${user.id}>)`, inline: true },
      { name: "Punição", value: store.CASE_TYPES[record.type].label, inline: true },
      { name: "Moderador", value: record.moderatorTag, inline: true },
      ...(record.durationMs ? [{ name: "Duração", value: formatDuration(record.durationMs), inline: true }] : []),
      { name: "Motivo da punição", value: record.reason },
    )
    .setTimestamp();
  if (!isMember) embed.setFooter({ text: "A pessoa está fora do servidor e não vê este canal. A decisão será enviada por DM." });
  const decision = (action, label, style) => new ButtonBuilder()
    .setCustomId(`appeal-${action}:${record.guildId}:${record.number}`).setLabel(label).setStyle(style);
  return {
    embeds: [embed],
    components: [new ActionRowBuilder().addComponents(
      decision("accept", "Aceitar e revogar", ButtonStyle.Success),
      decision("deny", "Negar", ButtonStyle.Danger),
      new ButtonBuilder().setCustomId("close_ticket").setLabel("Fechar ticket").setStyle(ButtonStyle.Secondary),
    )],
  };
}

async function submitAppeal(client, interaction, guildId, number) {
  await interaction.deferReply({ flags: EPHEMERAL });
  const { user } = interaction;
  const problem = await findAppealProblem(client, guildId, number, user.id);
  if (problem) return interaction.editReply(problem);

  const text = interaction.fields.getTextInputValue("text").trim() || "(sem texto)";
  const record = await store.claimAppeal(guildId, number, user.id, text);
  if (!record) return interaction.editReply("Este caso já foi apelado.");

  const guild = client.guilds.cache.get(guildId);
  let channel = null;
  try {
    const member = await guild.members.fetch(user.id).catch(() => null);
    const ticket = await client.ticketHandler.createTicket(guildId, user.id, `Apelação do caso #${number}`, user.tag, {
      caseNumber: number,
      ownerOutsideGuild: !member,
    });
    if (!ticket) {
      await store.releaseAppeal(guildId, number);
      return interaction.editReply("Você já tem um ticket aberto neste servidor. Encerre-o antes de apelar.");
    }
    channel = await client.ticketHandler.createTicketChannel(
      guild,
      ticket,
      client.settings.get(guildId, "ticketCategory") || null,
      null,
      client.settings.get(guildId, "moderationRoles") || [],
    );
    await channel.send(appealMessage(record, user, Boolean(member)));
    await store.setAppealTicket(guildId, number, ticket.ticketNumber);
    await client.ticketHandler.sendOpenLog(guildId, ticket, guild, user);
    return interaction.editReply(member
      ? `Apelação enviada. Acompanhe em <#${channel.id}>.`
      : "Apelação enviada. A equipe vai analisar e a decisão chega por aqui.");
  } catch (error) {
    // Com o canal criado, a equipe já consegue ver o ticket; sem ele, a pessoa pode tentar de novo.
    if (!channel) await store.releaseAppeal(guildId, number).catch(() => {});
    throw error;
  }
}

/** Desfaz a punição no Discord. Uma punição mais nova do mesmo tipo continua valendo. */
async function undoPunishment(guild, record, reason) {
  if (record.type === "warn") {
    await Warnings.updateOne(
      { guildId: guild.id, userId: record.userId },
      { $pull: { warnings: { caseNumber: record.number } } },
    );
    return;
  }
  if (record.type === "kick" || await store.hasNewerActiveCase(record)) return;
  if (record.type === "ban") {
    await guild.bans.remove(record.userId, reason).catch((error) => {
      if (error?.code !== UNKNOWN_BAN) throw error;
    });
    return;
  }
  const member = await guild.members.fetch(record.userId).catch(() => null);
  if (member?.isCommunicationDisabled()) await member.timeout(null, reason);
}

async function decideAppeal(client, interaction, guildId, number, accepted) {
  const { guild, member, user } = interaction;
  if (guild?.id !== guildId || !hasModerationPermission(client, member)) {
    return interaction.reply({ content: "Só a moderação pode decidir apelações.", flags: EPHEMERAL });
  }
  await interaction.deferReply();
  const pending = await store.getCase(guildId, number);
  if (pending?.userId === user.id) return interaction.editReply("Você não pode decidir a sua própria apelação.");

  const status = accepted ? "accepted" : "denied";
  const record = await store.moveAppeal(guildId, number, "pending", status, user.tag);
  if (!record) return interaction.editReply("Esta apelação já foi decidida.");

  if (accepted) {
    try {
      await undoPunishment(guild, record, `Apelação do caso #${number} aceita por ${user.tag}`);
    } catch (error) {
      await store.moveAppeal(guildId, number, status, "pending");
      console.error(`[Apelações] Falha ao revogar o caso #${number}:`, error?.message || error);
      return interaction.editReply("Não consegui desfazer a punição. Confira minhas permissões e tente de novo.");
    }
    await store.revokeCases(guildId, { number }, user.tag);
  }

  const label = accepted ? "aceita" : "negada";
  const target = await client.users.fetch(record.userId).catch(() => null);
  const notified = await target?.send({
    embeds: [new EmbedBuilder()
      .setColor(accepted ? "#3BA55D" : "#ED4245")
      .setTitle(`Apelação ${label}`)
      .setDescription(accepted
        ? `Sua apelação do caso #${number} em **${guild.name}** foi aceita e a punição foi revogada.`
        : `Sua apelação do caso #${number} em **${guild.name}** foi negada.`)],
  }).catch(() => null);

  await interaction.message.edit({ components: [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("close_ticket").setLabel("Fechar ticket").setStyle(ButtonStyle.Secondary),
  )] }).catch(() => {});
  await sendModerationLog(client, guild, {
    action: `Apelação ${label}`,
    caseNumber: number,
    moderator: user,
    target: target || { id: record.userId, tag: record.userTag },
  });
  return interaction.editReply(`Apelação **${label}** por ${user.tag}.${notified ? "" : " Não consegui avisar a pessoa por DM."}`);
}

/** Trata botões e formulários de apelação, que também chegam por DM. Devolve true quando era um deles. */
async function handleAppealInteraction(client, interaction) {
  const isButton = interaction.isButton?.();
  const isModal = interaction.isModalSubmit?.();
  if (!isButton && !isModal) return false;

  const match = (prefix) => parseId(interaction.customId, prefix);
  let action = null;
  let target = null;
  if (isModal) {
    target = match("appeal-modal");
    action = target && submitAppeal;
  } else if ((target = match("appeal"))) {
    action = showAppealForm;
  } else if ((target = match("appeal-accept") || match("appeal-deny"))) {
    const accepted = interaction.customId.startsWith("appeal-accept");
    action = (...args) => decideAppeal(...args, accepted);
  }
  if (!action) return false;

  try {
    await action(client, interaction, target.guildId, target.number);
  } catch (error) {
    console.error("[Apelações] Erro:", error);
    const content = "Ocorreu um erro ao processar a apelação. Tente de novo em instantes.";
    if (interaction.deferred) await interaction.editReply(content).catch(() => {});
    else if (!interaction.replied) await interaction.reply({ content, flags: EPHEMERAL }).catch(() => {});
  }
  return true;
}

module.exports = { handleAppealInteraction, showAppealForm };
