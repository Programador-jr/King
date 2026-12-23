const { runSlashCommand } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "botchat",
  description: "Configura o canal de confissões e os canais de música.",
  runSlash: async (client, interaction) => runSlashCommand(client, interaction, "botchat")
};
