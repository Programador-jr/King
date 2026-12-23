const { runSlashCommand } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "loja",
  description: "Mostra os itens e cargos à venda neste servidor.",
  runSlash: async (client, interaction) => runSlashCommand(client, interaction, "loja")
};
