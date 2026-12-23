const { runSlashCommand } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "prefix",
  description: "Altera o prefixo dos comandos de texto.",
  options: [
    { String: { name: "prefixo", description: "Novo prefixo, sem espaços", required: true } }
  ],
  runSlash: async (client, interaction) => runSlashCommand(client, interaction, "prefix", interaction.options.getString("prefixo").trim().split(/\s+/))
};
