const { MessageEmbed } = require("discord.js");
const ee = require("../../botconfig/embed.json");
const { announceRewards, coins, recordProgress } = require("../../handlers/economyProgress");
const { GLOBAL_SHOP, KINDS, describeKind } = require("../../handlers/globalShop");
const { buyItem, parseItemCode } = require("../../handlers/shop");

function describeDelivery(item) {
  if (item.guildId !== GLOBAL_SHOP) return `Você já recebeu o cargo <@&${item.roleId}>.`;
  const details = describeKind(item);
  if (item.kind === "banner") return `${details}, já equipado.`;
  return KINDS[item.kind].slot ? `${details} já equipado: aparece no seu saldo e no ranking.` : `${details}.`;
}

module.exports = {
  name: "comprar",
  category: "Economia",
  description: "Compra um item global ou um cargo do servidor.",
  aliases: ["buy"],
  usage: "comprar <codigo>",
  cooldown: 3,
  run: async (client, message, args) => {
    // A entrega do cargo pode passar dos 3 segundos que o Discord dá para responder.
    if (message.interaction && !message.interaction.deferred && !message.interaction.replied) {
      await message.interaction.deferReply();
    }
    const fail = (description) => message.reply({
      embeds: [new MessageEmbed().setColor(ee.wrongcolor).setTitle(`${client.allEmojis.x} Compra não realizada`).setDescription(description)]
    });

    const code = parseItemCode(args[0]);
    if (!code) return fail("Informe o código do item, como aparece na loja: `3` para um cargo ou `G3` para um item global.");

    const result = await buyItem(client, message.member, code);
    if (result.error) return fail(result.error);

    await message.reply({
      embeds: [
        new MessageEmbed()
          .setColor(ee.color)
          .setTitle(`${client.allEmojis.check_mark} Compra realizada`)
          .setDescription(`Você comprou **${result.item.name}**.\n${describeDelivery(result.item)}`)
          .addField("Preço", coins(result.item.price), true)
          .addField("Novo saldo", coins(result.balance), true)
          .setFooter(ee.footertext, ee.footericon)
      ]
    });
    const rewards = await recordProgress(message.author.id, { stats: { purchases: 1 } });
    return announceRewards(message.channel, message.author.id, rewards);
  }
};
