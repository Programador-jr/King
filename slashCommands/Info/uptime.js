const { runSlashCommand } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "uptime",
  description: "Mostra há quanto tempo o bot está online.",
  runSlash: async (client, interaction) => runSlashCommand(client, interaction, "uptime")
};
