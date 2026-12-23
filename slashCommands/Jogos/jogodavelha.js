const { runSlashCommand, buildMentions } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "jogodavelha",
  description: "Jogue jogo da velha contra o bot ou outra pessoa.",
  options: [
    { User: { name: "adversario", description: "Com quem jogar; vazio joga contra o bot", required: false } }
  ],
  runSlash: async (client, interaction) => runSlashCommand(client, interaction, "jogodavelha", [], buildMentions({
    users: interaction.options.getUser("adversario")
  }))
};
