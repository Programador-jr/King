/** Aplica punições registrando um caso numerado e avisando a pessoa. */
const { MessageActionRow, MessageButton, MessageEmbed } = require("discord.js");
const ee = require("../botconfig/embed.json");
const store = require("./caseStore");
const { formatDuration } = require("./moderationUtils");

const appealsEnabled = (client, guildId) => client.settings.get(guildId, "appealsEnabled") === true;

const appealButton = (guildId, number) => new MessageActionRow().addComponents(
  new MessageButton().setCustomId(`appeal:${guildId}:${number}`).setLabel("Apelar").setStyle("SECONDARY"),
);

/** Avisos sempre chegam por DM; as outras punições só quando dá para apelar delas. */
async function notifyUser({ client, guild, user, type, reason, durationMs, caseNumber }) {
  const canAppeal = Boolean(caseNumber) && appealsEnabled(client, guild.id);
  if (type !== "warn" && !canAppeal) return null;

  const embed = new MessageEmbed()
    .setColor(ee.color)
    .setTitle(store.CASE_TYPES[type].notice)
    .setDescription(`Servidor: **${guild.name}**`);
  if (caseNumber) embed.addField("Caso", `#${caseNumber}`, true);
  if (durationMs) embed.addField("Duração", formatDuration(durationMs), true);
  embed.addField("Motivo", reason, false);
  return user.send({
    embeds: [embed],
    components: canAppeal ? [appealButton(guild.id, caseNumber)] : [],
  }).catch(() => null);
}

/**
 * O caso e o aviso vêm antes da punição porque, depois de um banimento, o bot
 * pode não conseguir mais mandar DM. Se a punição falhar, os dois são desfeitos.
 */
async function punish({ client, message, type, user, reason, durationMs = null, execute }) {
  const { guild, author } = message;
  // São mais etapas que os 3 segundos que o Discord dá para responder a um comando slash.
  const { interaction } = message;
  if (interaction && !interaction.deferred && !interaction.replied) await interaction.deferReply();

  const record = await store.createCase(guild.id, {
    type,
    userId: user.id,
    userTag: user.tag,
    moderatorId: author.id,
    moderatorTag: author.tag,
    reason,
    durationMs,
  }).catch((error) => {
    // Sem banco, a punição continua valendo; só fica sem número.
    console.error("[Casos] Falha ao registrar o caso:", error?.message || error);
    return null;
  });
  const caseNumber = record?.number || null;
  const notice = await notifyUser({ client, guild, user, type, reason, durationMs, caseNumber });

  try {
    return { caseNumber, result: await execute(caseNumber) };
  } catch (error) {
    if (caseNumber) {
      await store.deleteCase(guild.id, caseNumber).catch((cleanupError) => {
        console.error(`[Casos] Falha ao remover o caso #${caseNumber}:`, cleanupError?.message || cleanupError);
      });
    }
    await notice?.delete().catch(() => {});
    throw error;
  }
}

/** Marca casos como revogados sem deixar uma falha do banco esconder que a punição já foi retirada. */
const revokeQuietly = (guildId, filter, revokedByTag) => store.revokeCases(guildId, filter, revokedByTag)
  .catch((error) => console.error("[Casos] Falha ao revogar casos:", error?.message || error));

const caseFields = (caseNumber) => (caseNumber ? [{ name: "Caso", value: `#${caseNumber}`, inline: true }] : []);

module.exports = { appealsEnabled, caseFields, punish, revokeQuietly };
