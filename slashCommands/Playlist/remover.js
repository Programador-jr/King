const { createPlaylistSubcommand, nameOption, scopeOption } = require("../../handlers/playlistSlash");

module.exports = createPlaylistSubcommand({
  name: "remover",
  description: "Remove uma playlist inteira ou só uma música dela.",
  options: [
    nameOption(),
    { Integer: { name: "posicao", description: "Posição da música (vazio remove a playlist inteira)", required: false } },
    scopeOption("De quem é a playlist (padrão: minha)")
  ]
});
