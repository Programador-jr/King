const { runSlashCommand, buildMentions } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "casos",
  description: "Lista o histórico de punições de um usuário.",
  options: [
    { User: { name: "usuario", description: "Usuário para consultar", required: true } },
    { Integer: { name: "pagina", description: "Página do histórico", required: false } }
  ],
  runSlash: async (client, interaction) => {
    const user = interaction.options.getUser("usuario");
    const member = interaction.options.getMember("usuario");
    const args = [user.id, String(interaction.options.getInteger("pagina") || 1)];
    return runSlashCommand(client, interaction, "casos", args, buildMentions({ users: [user], members: [member] }));
  }
};
