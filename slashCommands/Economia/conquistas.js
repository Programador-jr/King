const { runSlashCommand, buildMentions } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "conquistas",
  description: "Mostra as conquistas de economia de um usuário.",
  options: [{ User: { name: "usuario", description: "Usuário para consultar", required: false } }],
  runSlash: async (client, interaction) =>
    runSlashCommand(client, interaction, "conquistas", [], buildMentions({ users: [interaction.options.getUser("usuario")] }))
};
