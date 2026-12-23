const { runSlashCommand } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "ticketsettings",
  description: "Mostra ou altera as configurações de tickets.",
  options: [
    { StringChoices: { name: "acao", description: "O que fazer", required: true, choices: [["status","status"],["categoria","category"],["cargo_de_suporte","role"],["webhook","webhook"],["recriar_painel","panel"]] } },
    { Channel: { name: "categoria", description: "Para a ação categoria", required: false } },
    { Role: { name: "cargo", description: "Para a ação cargo de suporte", required: false } },
    { String: { name: "webhook", description: "URL, para a ação webhook", required: false } }
  ],
  runSlash: async (client, interaction) => {
    await interaction.deferReply({ flags: 64 });
    const action = interaction.options.getString("acao");
    const value = {
      category: interaction.options.getChannel("categoria")?.id,
      role: interaction.options.getRole("cargo")?.id,
      webhook: interaction.options.getString("webhook")
    }[action];
    return runSlashCommand(client, interaction, "ticketsettings", [action, value]);
  }
};
