const { createPlaylistSubcommand, nameOption, scopeOption } = require("../../handlers/playlistSlash");

module.exports = createPlaylistSubcommand({
  name: "adicionar",
  description: "Adiciona uma música ou link a uma playlist.",
  options: [
    nameOption(),
    { String: { name: "musica", description: "Nome ou link (vazio usa a música que está tocando)", required: false } },
    scopeOption("De quem é a playlist (padrão: minha)")
  ]
});
