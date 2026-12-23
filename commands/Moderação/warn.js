const { MessageEmbed } = require("discord.js");
const ee = require("../../botconfig/embed.json");
const Warnings = require("../../databases/warnings");
const {
  assertModerationPermission,
  resolveMember,
  sanitizeReason,
  checkHierarchy,
  sendModerationLog
} = require("../../handlers/moderationUtils");
const { caseFields, punish } = require("../../handlers/punishments");

module.exports = {
  name: "warn",
  category: "Moderação",
  aliases: ["aviso"],
  description: "Aplica um aviso a um usuário.",
  usage: "warn @usuario [motivo]",
  cooldown: 2,
  memberpermissions: ["MANAGE_ROLES"],
  requiredroles: [],
  alloweduserids: [],
  guildOnly: true,
  run: async (client, message, args) => {
    if (!assertModerationPermission(client, message)) return;

    const botMember = message.guild.members.me || message.guild.me;
    if (!botMember?.permissions?.has("MANAGE_ROLES")) {
      return message.reply({
        flags: 64,
        embeds: [
          new MessageEmbed()
            .setColor(ee.wrongcolor)
            .setTitle(`${client.allEmojis.x} **Eu não tenho permissão para gerenciar cargos.**`)
        ]
      });
    }

    const targetMember = await resolveMember(message, args[0]);
    if (!targetMember) {
      return message.reply({
        embeds: [
          new MessageEmbed()
            .setColor(ee.wrongcolor)
            .setTitle(`${client.allEmojis.x} **Usuário não encontrado.**`)
            .setDescription("Use: `warn @usuario [motivo]`")
        ]
      });
    }

    const hierarchyError = checkHierarchy(message.member, targetMember, botMember);
    if (hierarchyError) {
      return message.reply({
        embeds: [
          new MessageEmbed()
            .setColor(ee.wrongcolor)
            .setTitle(`${client.allEmojis.x} **Não foi possível avisar.**`)
            .setDescription(hierarchyError)
        ]
      });
    }

    const reason = sanitizeReason(args.slice(1).join(" "));
    const warningEntry = {
      id: `${Date.now()}`,
      reason,
      moderatorId: message.author.id,
      moderatorTag: message.author.tag,
      createdAt: new Date()
    };

    try {
      const { caseNumber, result: doc } = await punish({
        client, message, type: "warn", user: targetMember.user, reason,
        execute: (number) => Warnings.findOneAndUpdate(
          { guildId: message.guild.id, userId: targetMember.id },
          { $push: { warnings: { ...warningEntry, caseNumber: number } } },
          { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
        )
      });

      const totalWarnings = doc?.warnings?.length || 1;

      await message.reply({
        embeds: [
          new MessageEmbed()
            .setColor(ee.color)
            .setTitle(`${client.allEmojis.check_mark} **Aviso aplicado com sucesso.**`)
            .addField("Usuário", `${targetMember.user.tag}`, true)
            .addField("Total de avisos", String(totalWarnings), true)
            .addFields(caseFields(caseNumber))
            .addField("Motivo", reason, false)
        ]
      });

      await sendModerationLog(client, message.guild, {
        action: "Aviso",
        caseNumber,
        moderator: message.author,
        target: targetMember.user,
        reason,
        channel: message.channel
      });
    } catch (error) {
      console.error("[Warn] Erro:", error);
      return message.reply({
        embeds: [
          new MessageEmbed()
            .setColor(ee.wrongcolor)
            .setTitle(`${client.allEmojis.x} **Não foi possível aplicar o aviso.**`)
        ]
      });
    }
  }
};
