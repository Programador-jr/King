const { runSlashCommand } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "invite",
  description: "Envia o link de convite do bot.",
  runSlash: async (client, interaction) => runSlashCommand(client, interaction, "invite")
};
