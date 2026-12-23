const { runSlashCommand } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "caraoucoroa",
  description: "Jogue cara ou coroa.",
  options: [
    { StringChoices: { name: "palpite", description: "Seu palpite", required: false, choices: [["cara","cara"],["coroa","coroa"]] } }
  ],
  runSlash: async (client, interaction) => runSlashCommand(client, interaction, "caraoucoroa", [interaction.options.getString("palpite")])
};
