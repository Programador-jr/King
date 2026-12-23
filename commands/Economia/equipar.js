const { MessageEmbed } = require("discord.js");
const ee = require("../../botconfig/embed.json");
const { KINDS, toggleEquipped } = require("../../handlers/globalShop");

module.exports = {
  name: "equipar",
  category: "Economia",
  description: "Equipa ou tira um título, emblema ou banner seu.",
  aliases: ["equip"],
  usage: "equipar <codigo>",
  cooldown: 3,
  run: async (client, message, args) => {
    // Só itens globais são equipáveis, então o G é opcional aqui.
    const number = Number(String(args[0] || "").match(/^#?g?(\d{1,6})$/i)?.[1]);
    const result = number
      ? await toggleEquipped(message.author.id, number)
      : { error: "Informe o código do item, como aparece em `/economia inventario`." };
    if (result.error) {
      return message.reply({ embeds: [new MessageEmbed().setColor(ee.wrongcolor).setTitle(`${client.allEmojis.x} Nada foi alterado`).setDescription(result.error)] });
    }
    const { item, equipped } = result;
    const place = item.kind === "banner" ? "no seu perfil do painel" : "no seu saldo nem no ranking";
    return message.reply({
      embeds: [
        new MessageEmbed()
          .setColor(ee.color)
          .setTitle(`${client.allEmojis.check_mark} ${KINDS[item.kind].label} ${equipped ? "equipado" : "guardado"}`)
          .setDescription(equipped
            ? `**${item.name}** agora aparece ${place.replace(" nem ", " e ")}.`
            : `**${item.name}** não aparece mais ${place}.`)
          .setFooter(ee.footertext, ee.footericon)
      ]
    });
  }
};
