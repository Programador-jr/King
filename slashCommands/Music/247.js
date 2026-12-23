const { runSlashCommand, buildMentions } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "247",
  description: "Mantém o bot no canal de voz mesmo com a fila vazia.",
  options: [
    {
      StringChoices: {
        name: "modo",
        description: "Ligar ou desligar (vazio alterna)",
        required: false,
        choices: [["Ligar", "ligar"], ["Desligar", "desligar"]]
      }
    }
  ],
  runSlash: async (client, interaction) => {
    const mode = interaction.options.getString("modo");
    return runSlashCommand(client, interaction, "247", mode ? [mode] : [], buildMentions());
  }
};
