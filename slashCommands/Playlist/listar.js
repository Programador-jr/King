const { createPlaylistSubcommand, nameOption, scopeOption } = require("../../handlers/playlistSlash");

module.exports = createPlaylistSubcommand({
  name: "listar",
  description: "Lista as playlists ou as músicas de uma delas.",
  options: [nameOption(false), scopeOption("De quem são as playlists (vazio mostra todas)")]
});
