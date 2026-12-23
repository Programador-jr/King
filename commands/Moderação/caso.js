const { MessageEmbed } = require("discord.js");
const ee = require("../../botconfig/embed.json");
const { CASE_TYPES, getCase } = require("../../handlers/caseStore");
const { caseDetails, parseCaseNumber } = require("../../handlers/caseView");
const { assertModerationPermission } = require("../../handlers/moderationUtils");

module.exports = {
  name: "caso",
  category: "Moderação",
  aliases: ["case"],
  description: "Mostra os detalhes de um caso de moderação.",
  usage: "caso <numero>",
  cooldown: 2,
  memberpermissions: ["VIEW_AUDIT_LOG"],
  requiredroles: [],
  alloweduserids: [],
  guildOnly: true,
  run: async (client, message, args) => {
    if (!assertModerationPermission(client, message)) return;
    const fail = (title, description) => {
      const embed = new MessageEmbed().setColor(ee.wrongcolor).setTitle(`${client.allEmojis.x} **${title}**`);
      if (description) embed.setDescription(description);
      return message.reply({ embeds: [embed] });
    };

    const number = parseCaseNumber(args[0]);
    if (!number) return fail("Informe o número do caso.", "Use: `caso <numero>`");
    try {
      const record = await getCase(message.guild.id, number);
      if (!record) return fail(`O caso #${number} não existe.`);
      return message.reply({
        embeds: [
          new MessageEmbed()
            .setColor(ee.color)
            .setTitle(`Caso #${number}: ${CASE_TYPES[record.type].label}`)
            .addFields(caseDetails(record))
        ]
      });
    } catch (error) {
      console.error("[Caso] Erro:", error);
      return fail("Não foi possível consultar o caso.");
    }
  }
};
