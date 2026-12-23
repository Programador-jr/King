const { runSlashCommand } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "defaultfilter",
  description: "Mostra ou define os filtros padrão da fila.",
  options: [
    { String: { name: "filtros", description: "Nomes separados por espaço; vazio mostra os atuais", required: false } }
  ],
  runSlash: async (client, interaction) => runSlashCommand(client, interaction, "defaultfilter", (interaction.options.getString("filtros") || "").split(/\s+/).filter(Boolean))
};
