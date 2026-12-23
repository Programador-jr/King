const { runSlashCommand } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "defaultvolume",
  description: "Define o volume padrão do bot.",
  options: [
    { Integer: { name: "volume", description: "De 1 a 150", required: true } }
  ],
  runSlash: async (client, interaction) => runSlashCommand(client, interaction, "defaultvolume", [String(interaction.options.getInteger("volume"))])
};
