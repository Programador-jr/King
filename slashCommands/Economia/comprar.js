const { runSlashCommand } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "comprar",
  description: "Compra um item da loja do servidor.",
  options: [{ Integer: { name: "numero", description: "Número do item na loja", required: true } }],
  runSlash: async (client, interaction) =>
    runSlashCommand(client, interaction, "comprar", [String(interaction.options.getInteger("numero"))])
};
