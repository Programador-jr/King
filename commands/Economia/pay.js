const Discord = require("discord.js");
const ee = require("../../botconfig/embed.json");
const emojis = require("../../botconfig/emojis.json");
const UserCoins = require("../../databases/kingcoin");
const { getActiveCasinoSession } = require("../../handlers/casinoUtils");
const { parseWhole } = require("../../handlers/numbers");
const { refundCoins, spendCoins } = require("../../handlers/wallet");

module.exports = {
  name: "pay",
  category: "Economia",
  description: "Transfira King Coins para outro usuário.",
  aliases: ["transferir", "give", "enviar", "transfer"],
  run: async (client, message, args, default_prefix) => {
    const senderId = message.author.id;

    const targetUser = message.mentions.users.first();
    if (!targetUser) {
      const embed = new Discord.MessageEmbed()
        .setColor(ee.wrongcolor)
        .setTitle(`${emojis.x} Uso incorreto`)
        .setDescription("Mencione o usuário para quem deseja transferir.\n\n**Uso:** `!pay @usuario <quantia>`")
        .setFooter(ee.footertext, ee.footericon);
      return message.reply({ embeds: [embed] });
    }

    if (targetUser.bot) {
      const embed = new Discord.MessageEmbed()
        .setColor(ee.wrongcolor)
        .setTitle(`${emojis.x} Erro`)
        .setDescription("Você não pode transferir coins para bots!")
        .setFooter(ee.footertext, ee.footericon);
      return message.reply({ embeds: [embed] });
    }

    if (targetUser.id === senderId) {
      const embed = new Discord.MessageEmbed()
        .setColor(ee.wrongcolor)
        .setTitle(`${emojis.x} Erro`)
        .setDescription("Você não pode transferir coins para si mesmo!")
        .setFooter(ee.footertext, ee.footericon);
      return message.reply({ embeds: [embed] });
    }

    const amount = parseWhole(args[1]);
    if (!(amount > 0)) {
      const embed = new Discord.MessageEmbed()
        .setColor(ee.wrongcolor)
        .setTitle(`${emojis.x} Uso incorreto`)
        .setDescription("Informe uma quantia válida.\n\n**Uso:** `!pay @usuario <quantia>`")
        .setFooter(ee.footertext, ee.footericon);
      return message.reply({ embeds: [embed] });
    }

    // A aposta só é descontada no fim da rodada; transferir no meio deixaria o saldo negativo.
    if (getActiveCasinoSession(senderId)) {
      const embed = new Discord.MessageEmbed()
        .setColor(ee.wrongcolor)
        .setTitle(`${emojis.x} Rodada em andamento`)
        .setDescription("Termine sua rodada no cassino antes de transferir moedas.")
        .setFooter(ee.footertext, ee.footericon);
      return message.reply({ embeds: [embed] });
    }

    const senderData = await spendCoins(senderId, amount);

    if (!senderData) {
      const senderBalance = (await UserCoins.findOne({ userId: senderId }))?.coins || 0;
      const embed = new Discord.MessageEmbed()
        .setColor(ee.wrongcolor)
        .setTitle(`${emojis.x} Saldo insuficiente`)
        .setDescription(`Você tem **${senderBalance}** ${emojis.King_Coin}.\nNecesita de **${amount}** para completar a transferência.`)
        .setFooter(ee.footertext, ee.footericon);
      return message.reply({ embeds: [embed] });
    }

    let targetData;
    try {
      targetData = await UserCoins.findOneAndUpdate(
        { userId: targetUser.id },
        { $inc: { coins: amount }, $setOnInsert: { totalEarned: amount } },
        { upsert: true, returnDocument: "after" }
      );
    } catch (error) {
      await refundCoins(senderId, amount);
      throw error;
    }

    const newSenderBalance = senderData.coins;
    const newTargetBalance = targetData.coins;

    const embed = new Discord.MessageEmbed()
      .setColor(ee.color)
      .setAuthor(`${message.author.tag}`, message.author.displayAvatarURL({ dynamic: true, size: 2048 }))
      .setTitle(`${emojis.check_mark} Transferência realizada!`)
      .setDescription(`${message.author} transferiu **${amount.toLocaleString("pt-BR")}** ${emojis.King_Coin} para ${targetUser}`)
      .addField("Seu novo saldo", `**${newSenderBalance.toLocaleString("pt-BR")}** ${emojis.King_Coin}`, true)
      .addField(`Saldo de ${targetUser.username}`, `**${newTargetBalance.toLocaleString("pt-BR")}** ${emojis.King_Coin}`, true)
      .setFooter(ee.footertext, ee.footericon);

    message.reply({ embeds: [embed] });
  }
};