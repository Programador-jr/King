const Discord = require("discord.js");
const ee = require("../../botconfig/embed.json");
const emojis = require("../../botconfig/emojis.json");

const { createVoteButtons } = require("../../handlers/voteReminder");
const { BASE_REWARD } = require("../../handlers/voteReward");

module.exports = {
  name: "votar",
  category: "Utilidade",
  description: "Mostra o link para votar no bot no Top.gg.",
  aliases: ["vote", "topgg"],
  run: async (client, message, args, default_prefix) => {
    const embed = new Discord.MessageEmbed()
      .setColor(ee.color)
      .setAuthor(`${message.author.tag}`, message.author.displayAvatarURL({ dynamic: true, size: 2048 }))
      .setTitle(`Vote no King Bot!`)
      .setDescription(`Ajude o bot a crescer votando no Top.gg!\n\nCada voto te dá **${BASE_REWARD}** ${emojis.King_Coin} de recompensa, e dá para votar a cada 12 horas.`)
      .setFooter(ee.footertext, ee.footericon);

    return message.reply({ embeds: [embed], components: await createVoteButtons(client, message.author.id, { manage: true }) });
  }
};
