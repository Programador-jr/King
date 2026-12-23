const { runSlashCommand } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "missoes",
  description: "Mostra suas missões de hoje e o limite do cassino.",
  runSlash: async (client, interaction) => runSlashCommand(client, interaction, "missoes")
};
