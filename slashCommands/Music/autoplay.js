const { runSlashCommand, buildMentions } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "autoplay",
  description: "Liga ou desliga a fila infinita, com músicas relacionadas.",
  options: [],
  runSlash: async (client, interaction) => {
    const args = [];
    const mentions = buildMentions();
    return runSlashCommand(client, interaction, "autoplay", args, mentions);
  }
};
