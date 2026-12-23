const { runSlashCommand } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "comprar",
  description: "Compra um item global ou um cargo do servidor.",
  options: [{ String: { name: "codigo", description: "Código na loja: 3 para um cargo, G3 para um item global", required: true } }],
  runSlash: async (client, interaction) =>
    runSlashCommand(client, interaction, "comprar", [interaction.options.getString("codigo").trim()])
};
