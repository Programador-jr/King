/** Monta os subcomandos de /playlist, que só mudam nas opções. */
const { runPlaylistAction } = require("./playlistActions");

const nameOption = (required = true) => ({ String: { name: "nome", description: "Nome da playlist", required } });
const scopeOption = (description) => ({
  StringChoices: {
    name: "de",
    description,
    required: false,
    choices: [["Minha", "usuario"], ["Servidor", "servidor"]],
  },
});

const createPlaylistSubcommand = ({ name, description, options }) => ({
  name,
  description,
  // Faz a restrição de canais de música valer também aqui.
  category: "Musica",
  options,
  runSlash: async (client, interaction) => {
    await interaction.deferReply();
    const embed = await runPlaylistAction(name, {
      client,
      member: interaction.member,
      textChannel: interaction.channel,
      scope: interaction.options.getString("de"),
      name: interaction.options.getString("nome"),
      query: name === "adicionar" ? interaction.options.getString("musica") : null,
      position: name === "remover" ? interaction.options.getInteger("posicao") : null,
    });
    return interaction.editReply({ embeds: [embed] });
  },
});

module.exports = { createPlaylistSubcommand, nameOption, scopeOption };
