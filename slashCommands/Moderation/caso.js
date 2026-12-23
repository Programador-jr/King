const { runSlashCommand } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "caso",
  description: "Mostra os detalhes de um caso de moderação.",
  options: [{ Integer: { name: "numero", description: "Número do caso", required: true } }],
  runSlash: async (client, interaction) =>
    runSlashCommand(client, interaction, "caso", [String(interaction.options.getInteger("numero"))])
};
