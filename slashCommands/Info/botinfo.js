const { runSlashCommand } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "botinfo",
  description: "Mostra informações sobre o bot.",
  runSlash: async (client, interaction) => runSlashCommand(client, interaction, "botinfo")
};
