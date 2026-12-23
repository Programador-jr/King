const { MessageEmbed } = require("discord.js");
const ee = require("../../botconfig/embed.json");
const { listCases } = require("../../handlers/caseStore");
const { caseLine } = require("../../handlers/caseView");
const { assertModerationPermission, resolveMember, resolveUser } = require("../../handlers/moderationUtils");

module.exports = {
  name: "casos",
  category: "Moderação",
  aliases: ["cases"],
  description: "Lista o histórico de punições de um usuário.",
  usage: "casos @usuario [pagina]",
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

    // Quem foi banido ou saiu também tem histórico.
    const user = (await resolveMember(message, args[0]))?.user || await resolveUser(client, args[0]);
    if (!user) return fail("Usuário não encontrado.", "Use: `casos @usuario [pagina]`");
    try {
      const { cases, total, page, pages } = await listCases(message.guild.id, user.id, parseInt(args[1], 10) || 1);
      return message.reply({
        embeds: [
          new MessageEmbed()
            .setColor(ee.color)
            .setTitle(`Casos de ${user.tag}`)
            .setDescription(cases.length ? cases.map(caseLine).join("\n") : "Nenhum caso registrado.")
            .setFooter({ text: `${total} caso(s). Página ${page} de ${pages}.` })
        ]
      });
    } catch (error) {
      console.error("[Casos] Erro:", error);
      return fail("Não foi possível consultar os casos.");
    }
  }
};
