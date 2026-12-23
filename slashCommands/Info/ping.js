const { runSlashCommand } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "ping",
  description: "Mostra a latência do bot.",
  runSlash: async (client, interaction) => runSlashCommand(client, interaction, "ping")
};
