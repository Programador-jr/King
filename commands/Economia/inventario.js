const { MessageEmbed } = require("discord.js");
const ee = require("../../botconfig/embed.json");
const { listInventory } = require("../../handlers/shop");

module.exports = {
  name: "inventario",
  category: "Economia",
  description: "Mostra o que você comprou na loja deste servidor.",
  aliases: ["inventory", "compras"],
  usage: "inventario",
  cooldown: 3,
  run: async (client, message) => {
    const items = await listInventory(message.guild.id, message.author.id);
    return message.reply({
      embeds: [
        new MessageEmbed()
          .setColor(ee.color)
          .setTitle(`Compras de ${message.author.username}`)
          .setDescription(items.length
            ? items.map((item) => `**${item.amount}x** ${item._id.name} (última <t:${Math.floor(new Date(item.lastAt).getTime() / 1000)}:d>)`).join("\n")
            : "Você ainda não comprou nada neste servidor.")
          .setFooter(ee.footertext, ee.footericon)
      ]
    });
  }
};
