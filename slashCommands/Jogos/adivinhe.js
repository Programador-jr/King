const { runSlashCommand } = require("../../handlers/slashCommandUtils");
const { ALL_THEMES, ROUND_CHOICES, themes } = require("../../handlers/guessSong");

module.exports = {
  name: "adivinhe",
  description: "Adivinhe a música que o King está tocando e ganhe King Coins.",
  options: [
    { StringChoices: { name: "tema", description: "Estilo das músicas; vazio mistura todos", required: false, choices: [["Todos", ALL_THEMES], ...Object.entries(themes).map(([id, { label }]) => [label, id])] } },
    { StringChoices: { name: "rodadas", description: "Quantas músicas; vazio são 5", required: false, choices: ROUND_CHOICES.map((count) => [String(count), String(count)]) } }
  ],
  runSlash: async (client, interaction) => runSlashCommand(client, interaction, "adivinhe", [interaction.options.getString("tema"), interaction.options.getString("rodadas")])
};
