const { runSlashCommand } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "equipar",
  description: "Equipa ou tira um título, emblema ou banner seu.",
  options: [{ String: { name: "codigo", description: "Código no inventário, como G3", required: true } }],
  runSlash: async (client, interaction) => runSlashCommand(client, interaction, "equipar", [interaction.options.getString("codigo").trim()])
};
