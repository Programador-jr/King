const { MessageEmbed } = require("discord.js");
const ee = require("../../botconfig/embed.json");
const { coins } = require("../../handlers/economyProgress");
const { GLOBAL_SHOP, describeKind } = require("../../handlers/globalShop");
const { itemCode, listItems } = require("../../handlers/shop");

/** Limites do Discord: por descrição e pela soma dos embeds de uma mensagem. */
const MAX_DESCRIPTION = 4096;
const MAX_MESSAGE = 5800;

function itemLines(item, withDescription) {
  const stock = item.stock === null ? "" : ` (${item.stock > 0 ? `restam ${item.stock}` : "esgotado"})`;
  return [
    `\`${itemCode(item)}\` **${item.name}** por ${coins(item.price)}${stock}`,
    item.guildId === GLOBAL_SHOP ? describeKind(item) : `Cargo <@&${item.roleId}>, vendido por <@${item.sellerId}>`,
    withDescription && item.description
  ].filter(Boolean).join("\n");
}

function buildShopEmbed(title, items, emptyText) {
  const render = (withDescription) => items.map((item) => itemLines(item, withDescription)).join("\n\n");
  const full = render(true);
  return new MessageEmbed()
    .setColor(ee.color)
    .setTitle(title)
    .setDescription((full.length <= MAX_DESCRIPTION ? full : render(false)).slice(0, MAX_DESCRIPTION) || emptyText);
}

module.exports = {
  name: "loja",
  category: "Economia",
  description: "Mostra a loja global e os cargos à venda neste servidor.",
  aliases: ["shop", "store"],
  usage: "loja",
  cooldown: 3,
  run: async (client, message) => {
    const [globalItems, roles] = await Promise.all([listItems(GLOBAL_SHOP), listItems(message.guild.id)]);
    const globalEmbed = buildShopEmbed("Loja global", globalItems, "Nenhum item global à venda no momento.");
    const serverEmbed = buildShopEmbed(`Cargos de ${message.guild.name}`, roles, "Este servidor ainda não vende cargos. A administração os adiciona pelo painel do King.")
      .setFooter({ text: "Compre com /economia comprar e o código do item, como 3 ou G3.", iconURL: ee.footericon });
    if (globalEmbed.data.description.length + serverEmbed.data.description.length <= MAX_MESSAGE) {
      return message.reply({ embeds: [globalEmbed, serverEmbed] });
    }
    await message.reply({ embeds: [globalEmbed] });
    return message.channel.send({ embeds: [serverEmbed] });
  }
};
