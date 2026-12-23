const { showAppealForm } = require("../../handlers/appeals");

module.exports = {
  name: "apelar",
  description: "Pede a revisão de uma punição que você recebeu.",
  options: [{ Integer: { name: "caso", description: "Número do caso", required: true } }],
  runSlash: async (client, interaction) =>
    showAppealForm(client, interaction, interaction.guildId, interaction.options.getInteger("caso"))
};
