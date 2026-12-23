const { runSlashCommand, buildMentions } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "ticketremove",
  description: "Remove um usuário do ticket.",
  options: [
    { User: { name: "usuario", description: "Usuário", required: true } }
  ],
  runSlash: async (client, interaction) => runSlashCommand(client, interaction, "ticketremove", [], buildMentions({
    members: interaction.options.getMember("usuario")
  }))
};
