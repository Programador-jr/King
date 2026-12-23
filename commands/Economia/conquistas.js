const { MessageEmbed } = require("discord.js");
const ee = require("../../botconfig/embed.json");
const economy = require("../../botconfig/economy.json");
const UserCoins = require("../../databases/kingcoin");
const { coins } = require("../../handlers/economyProgress");

module.exports = {
  name: "conquistas",
  category: "Economia",
  description: "Mostra as conquistas de economia de um usuário.",
  aliases: ["achievements", "conquista"],
  usage: "conquistas [@usuario]",
  cooldown: 3,
  run: async (client, message) => {
    const user = message.mentions.users.first() || message.author;
    const data = await UserCoins.findOne({ userId: user.id }).lean();
    const unlocked = new Set(data?.achievements || []);
    const total = economy.achievements.filter(({ id }) => unlocked.has(id)).length;
    return message.reply({
      embeds: [
        new MessageEmbed()
          .setColor(ee.color)
          .setTitle(`Conquistas de ${user.username} (${total} de ${economy.achievements.length})`)
          .addFields(economy.achievements.map((item) => ({
            name: item.name,
            value: `${item.description}\n${unlocked.has(item.id)
              ? `Desbloqueada (+${coins(item.reward)})`
              : `${Math.min(data?.stats?.[item.stat] || 0, item.goal)} de ${item.goal}, vale ${coins(item.reward)}`}`
          })))
          .setFooter(ee.footertext, ee.footericon)
      ]
    });
  }
};
