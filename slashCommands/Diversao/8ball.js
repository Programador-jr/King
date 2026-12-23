const { runSlashCommand } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "8ball",
  description: "Pergunte algo à bola mágica.",
  options: [
    { String: { name: "pergunta", description: "Sua pergunta", required: true } }
  ],
  runSlash: async (client, interaction) => runSlashCommand(client, interaction, "8ball", [interaction.options.getString("pergunta")])
};
