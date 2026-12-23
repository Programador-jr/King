const { runSlashCommand } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "commandcount",
  description: "Mostra a quantidade de comandos e categorias.",
  runSlash: async (client, interaction) => runSlashCommand(client, interaction, "commandcount")
};
