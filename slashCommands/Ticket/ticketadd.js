const { runSlashCommand, buildMentions } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "ticketadd",
  description: "Adiciona um usuário ao ticket.",
  options: [
    { User: { name: "usuario", description: "Usuário", required: true } }
  ],
  runSlash: async (client, interaction) => runSlashCommand(client, interaction, "ticketadd", [], buildMentions({
    members: interaction.options.getMember("usuario")
  }))
};
