const { MessageEmbed } = require("discord.js");
const ee = require("../../botconfig/embed.json");
const emojis = require("../../botconfig/emojis.json");
const { coins } = require("../../handlers/economyProgress");
const { GLOBAL_SHOP, KINDS, describeKind } = require("../../handlers/globalShop");
const { itemCode, listItems } = require("../../handlers/shop");

/** Limites do Discord: por descrição e pela soma dos embeds de uma mensagem. */
const MAX_DESCRIPTION = 4096;
const MAX_MESSAGE = 5800;

const stockText = ({ stock }) => (stock === null ? "" : ` (${stock > 0 ? `restam ${stock}` : "esgotado"})`);

/** Uma linha por item, separados por tipo: a loja global não tem limite de itens. */
function globalLines(items) {
  return Object.entries(KINDS).flatMap(([kind, { plural, slot }]) => {
    const list = items.filter((item) => item.kind === kind);
    if (!list.length) return [];
    return [`\n**${plural}**`, ...list.map((item) => `\`${itemCode(item)}\` ${item.emoji ? `${item.emoji} ` : ""}${item.name}: **${item.price.toLocaleString("pt-BR")}**${stockText(item)}${slot ? "" : `. ${describeKind(item)}`}`)];
  });
}

const roleLines = (items) => items.map((item) => [
  `\`${itemCode(item)}\` **${item.name}** por ${coins(item.price)}${stockText(item)}`,
  `Cargo <@&${item.roleId}>, vendido por <@${item.sellerId}>`,
  item.description
].filter(Boolean).join("\n") + "\n");

/** Junta as linhas em textos que cabem em um embed, sem cortar nenhuma ao meio. */
function paginate(lines) {
  const pages = [""];
  for (const line of lines) {
    if (pages.at(-1).length + line.length + 1 > MAX_DESCRIPTION) pages.push("");
    pages[pages.length - 1] += `${line}\n`;
  }
  return pages.map((page) => page.trim());
}

const buildShopEmbeds = (title, lines, emptyText) => paginate(lines).map((page) => new MessageEmbed()
  .setColor(ee.color)
  .setTitle(title)
  .setDescription(page || emptyText));

module.exports = {
  name: "loja",
  category: "Economia",
  description: "Mostra a loja global e os cargos à venda neste servidor.",
  aliases: ["shop", "store"],
  usage: "loja",
  cooldown: 3,
  run: async (client, message) => {
    const [globalItems, roles] = await Promise.all([listItems(GLOBAL_SHOP), listItems(message.guild.id)]);
    const embeds = [
      ...buildShopEmbeds("Loja global", globalItems.length ? [`Preços em King Coins ${emojis.King_Coin}`, ...globalLines(globalItems)] : [], "Nenhum item global à venda no momento."),
      ...buildShopEmbeds(`Cargos de ${message.guild.name}`, roleLines(roles), "Este servidor ainda não vende cargos. A administração os adiciona pelo painel do King.")
    ];
    embeds.at(-1).setFooter({ text: "Compre com /economia comprar e o código do item, como 3 ou G3. As artes dos banners estão no seu perfil do painel.", iconURL: ee.footericon });
    const messages = [[]];
    for (const embed of embeds) {
      const size = [...messages.at(-1), embed].reduce((sum, { data }) => sum + data.description.length, 0);
      if (size > MAX_MESSAGE) messages.push([]);
      messages.at(-1).push(embed);
    }
    await message.reply({ embeds: messages.shift() });
    for (const page of messages) await message.channel.send({ embeds: page });
  }
};
