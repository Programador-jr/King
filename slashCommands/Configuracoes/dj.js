const { runSlashCommand } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "dj",
  description: "Gerencia os cargos de DJ do servidor.",
  runSlash: async (client, interaction) => runSlashCommand(client, interaction, "dj")
};
