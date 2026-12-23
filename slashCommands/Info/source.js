const { runSlashCommand } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "source",
  description: "Mostra onde está o código-fonte do bot.",
  runSlash: async (client, interaction) => runSlashCommand(client, interaction, "source")
};
