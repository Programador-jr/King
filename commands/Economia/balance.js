const { AttachmentBuilder, MessageEmbed } = require("discord.js");
const ee = require("../../botconfig/embed.json");
const UserCoins = require("../../databases/kingcoin");
const { coins } = require("../../handlers/economyProgress");
const { decorateName } = require("../../handlers/globalShop");
const { getProfileCard } = require("../../handlers/profile");
const { deferSlashReply } = require("../../handlers/slashCommandUtils");

module.exports = {
  name: "balance",
  category: "Economia",
  description: "Mostra o perfil com banner, emblema, título e saldo de King Coins.",
  aliases: ["bal", "saldo", "coins", "perfil", "profile"],
  usage: "balance [@usuario]",
  cooldown: 3,
  run: async (client, message, args) => {
    await deferSlashReply(message);
    const user = message.mentions.users.first() || client.users.cache.get(args[0]) || message.author;
    const wallet = await UserCoins.findOneOrCreate(user.id);
    const embed = new MessageEmbed()
      .setColor(ee.color)
      .setDescription(decorateName(wallet, user.username))
      .addField("Saldo atual", coins(wallet.coins), true)
      .addField("Total ganho", coins(wallet.totalEarned), true);
    const card = await getProfileCard(client, user.id).catch((error) => {
      console.error("[Perfil] Falha ao desenhar o cartão:", error);
      return null;
    });
    // Sem a imagem, o saldo ainda aparece em texto.
    return message.reply({ embeds: [embed], files: card ? [new AttachmentBuilder(card, { name: "perfil.webp" })] : [] });
  }
};
