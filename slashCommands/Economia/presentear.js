const { runSlashCommand, buildMentions } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "presentear",
  description: "Envia King Coins ou um item da loja global para outra pessoa.",
  options: [
    { User: { name: "usuario", description: "Quem vai receber", required: true } },
    { String: { name: "presente", description: "Quantia de King Coins, como 5.000, ou código de item, como G3", required: true } }
  ],
  runSlash: async (client, interaction) => {
    const user = interaction.options.getUser("usuario");
    const mentions = buildMentions({ users: [user], members: [interaction.options.getMember("usuario")] });
    return runSlashCommand(client, interaction, "presentear", [user.id, interaction.options.getString("presente").trim()], mentions);
  }
};
