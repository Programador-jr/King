const { runSlashCommand } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "painelticket",
  description: "Cria um painel de tickets neste canal.",
  runSlash: async (client, interaction) => {
    await interaction.deferReply({ flags: 64 });
    return runSlashCommand(client, interaction, "painelticket");
  }
};
