const { runSlashCommand } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "ppt",
  description: "Jogue pedra, papel e tesoura contra o bot.",
  options: [
    { StringChoices: { name: "jogada", description: "Sua jogada; vazio mostra os botões", required: false, choices: [["pedra","pedra"],["papel","papel"],["tesoura","tesoura"]] } }
  ],
  runSlash: async (client, interaction) => runSlashCommand(client, interaction, "ppt", [interaction.options.getString("jogada")])
};
