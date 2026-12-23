const { MessageEmbed } = require("discord.js");
const ee = require("../../botconfig/embed.json");
const { coins } = require("../../handlers/economyProgress");
const { listItems } = require("../../handlers/shop");

module.exports = {
  name: "loja",
  category: "Economia",
  description: "Mostra os itens e cargos à venda neste servidor.",
  aliases: ["shop", "store"],
  usage: "loja",
  cooldown: 3,
  run: async (client, message) => {
    const items = await listItems(message.guild.id);
    const embed = new MessageEmbed()
      .setColor(ee.color)
      .setTitle(`Loja de ${message.guild.name}`)
      .setFooter(ee.footertext, ee.footericon);
    if (!items.length) {
      embed.setDescription("A loja deste servidor ainda está vazia. A administração adiciona itens pelo painel do King.");
      return message.reply({ embeds: [embed] });
    }
    embed.setDescription("Compre com `/economia comprar` e o número do item.");
    embed.addFields(items.map((item) => ({
      name: `#${item.number} ${item.name}`,
      value: [
        coins(item.price) + (item.stock === null ? "" : ` (${item.stock > 0 ? `restam ${item.stock}` : "esgotado"})`),
        item.roleId && `Cargo: <@&${item.roleId}>`,
        item.description
      ].filter(Boolean).join("\n")
    })));
    return message.reply({ embeds: [embed] });
  }
};
