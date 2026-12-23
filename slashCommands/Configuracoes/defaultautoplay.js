const { runSlashCommand } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "defaultautoplay",
  description: "Liga ou desliga o autoplay padrão.",
  runSlash: async (client, interaction) => runSlashCommand(client, interaction, "defaultautoplay")
};
