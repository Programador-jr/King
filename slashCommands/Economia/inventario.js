const { runSlashCommand } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "inventario",
  description: "Mostra seus itens globais e os cargos comprados neste servidor.",
  runSlash: async (client, interaction) => runSlashCommand(client, interaction, "inventario")
};
