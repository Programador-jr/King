const { createPlaylistSubcommand, nameOption, scopeOption } = require("../../handlers/playlistSlash");

module.exports = createPlaylistSubcommand({
  name: "tocar",
  description: "Toca uma playlist salva.",
  options: [nameOption(), scopeOption("De quem é a playlist (vazio procura nas suas e depois no servidor)")]
});
