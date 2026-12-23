const { runSlashCommand } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "inventario",
  description: "Mostra o que você comprou na loja deste servidor.",
  runSlash: async (client, interaction) => runSlashCommand(client, interaction, "inventario")
};
