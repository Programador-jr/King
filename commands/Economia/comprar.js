const { MessageEmbed } = require("discord.js");
const ee = require("../../botconfig/embed.json");
const { announceRewards, coins, recordProgress } = require("../../handlers/economyProgress");
const { buyItem } = require("../../handlers/shop");

module.exports = {
  name: "comprar",
  category: "Economia",
  description: "Compra um item da loja do servidor.",
  aliases: ["buy"],
  usage: "comprar <numero>",
  cooldown: 3,
  run: async (client, message, args) => {
    // A entrega do cargo pode passar dos 3 segundos que o Discord dá para responder.
    if (message.interaction && !message.interaction.deferred && !message.interaction.replied) {
      await message.interaction.deferReply();
    }
    const fail = (description) => message.reply({
      embeds: [new MessageEmbed().setColor(ee.wrongcolor).setTitle(`${client.allEmojis.x} Compra não realizada`).setDescription(description)]
    });

    const number = Number(String(args[0] || "").match(/^#?(\d{1,6})$/)?.[1]);
    if (!number) return fail("Informe o número do item, como aparece na loja.");

    const result = await buyItem(client, message.member, number);
    if (result.error) return fail(result.error);

    await message.reply({
      embeds: [
        new MessageEmbed()
          .setColor(ee.color)
          .setTitle(`${client.allEmojis.check_mark} Compra realizada`)
          .setDescription(result.item.roleId
            ? `Você comprou **${result.item.name}** e já recebeu o cargo <@&${result.item.roleId}>.`
            : `Você comprou **${result.item.name}**. A entrega é feita pela equipe do servidor.`)
          .addField("Preço", coins(result.item.price), true)
          .addField("Novo saldo", coins(result.balance), true)
          .setFooter(ee.footertext, ee.footericon)
      ]
    });
    const rewards = await recordProgress(message.author.id, { stats: { purchases: 1 } });
    return announceRewards(message.channel, message.author.id, rewards);
  }
};
