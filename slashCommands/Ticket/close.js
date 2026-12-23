const { runSlashCommand } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "close",
  description: "Fecha o ticket deste canal.",
  runSlash: async (client, interaction) => {
    await interaction.deferReply({ flags: 64 });
    return runSlashCommand(client, interaction, "close");
  }
};
