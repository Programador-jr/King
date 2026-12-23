const { MessageEmbed } = require("discord.js");
const ee = require("../../botconfig/embed.json");
const { badgeEmoji } = require("../../handlers/badges");
const UserCoins = require("../../databases/kingcoin");
const { KINDS, listCosmetics } = require("../../handlers/globalShop");
const { listInventory } = require("../../handlers/shop");

/** Cabe na descrição do embed mesmo com nomes longos; o painel mostra todos. */
const MAX_LINES = 25;

module.exports = {
  name: "inventario",
  category: "Economia",
  description: "Mostra seus itens globais e os cargos comprados neste servidor.",
  aliases: ["inventory", "compras"],
  usage: "inventario",
  cooldown: 3,
  run: async (client, message) => {
    const userId = message.author.id;
    const [user, cosmetics, roles] = await Promise.all([
      UserCoins.findOne({ userId }).lean(),
      listCosmetics(userId),
      listInventory(message.guild.id, userId)
    ]);
    const cosmeticLines = cosmetics.map(({ itemNumber, kind, name, emoji, icon }) => {
      const equipped = user?.[KINDS[kind].slot]?.number === itemNumber;
      return `\`G${itemNumber}\` ${KINDS[kind].label}: ${kind === "badge" ? `${badgeEmoji({ emoji, icon })} ` : ""}**${name}**${equipped ? " (equipado)" : ""}`;
    });
    const roleLines = roles.map((item) => `**${item._id.name}** (comprado em <t:${Math.floor(new Date(item.lastAt).getTime() / 1000)}:d>)`);
    const embed = new MessageEmbed()
      .setColor(ee.color)
      .setTitle(`Inventário de ${message.author.username}`)
      .setDescription(cosmeticLines.length
        ? `${cosmeticLines.slice(0, MAX_LINES).join("\n")}${cosmeticLines.length > MAX_LINES ? `\nE mais ${cosmeticLines.length - MAX_LINES}, no seu perfil do painel.` : ""}\n\nTroque com \`/economia equipar\` e o código.`
        : "Você ainda não tem títulos, emblemas nem banners. Veja a `/economia loja`.")
      .addField("Proteções de sequência", String(user?.streakShields || 0))
      .setFooter(ee.footertext, ee.footericon);
    if (roleLines.length) embed.addField("Cargos comprados neste servidor", roleLines.join("\n").slice(0, 1024));
    return message.reply({ embeds: [embed] });
  }
};
