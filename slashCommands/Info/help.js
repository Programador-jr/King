const { runSlashCommand } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "help",
  description: "Mostra todos os comandos, uma categoria ou um comando.",
  options: [
    { String: { name: "busca", description: "Nome do comando ou da categoria", required: false } }
  ],
  runSlash: async (client, interaction) => runSlashCommand(client, interaction, "help", [interaction.options.getString("busca")])
};
