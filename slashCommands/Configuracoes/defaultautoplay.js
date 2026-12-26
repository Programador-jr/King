const { runSlashCommand } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "defaultautoplay",
  description: "Define se a fila infinita já começa ligada.",
  runSlash: async (client, interaction) => runSlashCommand(client, interaction, "defaultautoplay")
};
