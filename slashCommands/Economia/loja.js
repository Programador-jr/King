const { runSlashCommand } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "loja",
  description: "Mostra a loja global e os cargos à venda neste servidor.",
  runSlash: async (client, interaction) => runSlashCommand(client, interaction, "loja")
};
