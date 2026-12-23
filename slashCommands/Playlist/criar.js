const { createPlaylistSubcommand, nameOption, scopeOption } = require("../../handlers/playlistSlash");

module.exports = createPlaylistSubcommand({
  name: "criar",
  description: "Cria uma playlist sua ou do servidor.",
  options: [nameOption(), scopeOption("De quem é a playlist (padrão: minha)")]
});
