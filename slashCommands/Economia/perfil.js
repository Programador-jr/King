const { runSlashCommand, buildMentions } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "perfil",
  description: "Mostra o perfil com banner, emblema, título e saldo.",
  options: [
    { "User": { "name": "usuario", "description": "Usuário para ver o perfil (opcional)", "required": false } }
  ],
  runSlash: async (client, interaction) => {
    const user = interaction.options.getUser("usuario");
    const mentions = buildMentions({ users: [user], members: [interaction.options.getMember("usuario")] });
    return runSlashCommand(client, interaction, "balance", user ? [user.id] : [], mentions);
  }
};
