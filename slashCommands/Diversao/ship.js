const { runSlashCommand, buildMentions } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "ship",
  description: "Calcula a compatibilidade entre dois usuários.",
  options: [
    { User: { name: "usuario1", description: "Primeiro usuário", required: true } },
    { User: { name: "usuario2", description: "Segundo usuário", required: true } }
  ],
  runSlash: async (client, interaction) => runSlashCommand(client, interaction, "ship", [], buildMentions({
    users: [interaction.options.getUser("usuario1"), interaction.options.getUser("usuario2")]
  }))
};
