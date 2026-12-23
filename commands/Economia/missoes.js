const { MessageEmbed } = require("discord.js");
const ee = require("../../botconfig/embed.json");
const economy = require("../../botconfig/economy.json");
const { coins, dayKey, getToday, questsOfDay } = require("../../handlers/economyProgress");

module.exports = {
  name: "missoes",
  category: "Economia",
  description: "Mostra suas missões de hoje e o limite do cassino.",
  aliases: ["quests", "missao"],
  usage: "missoes",
  cooldown: 3,
  run: async (client, message) => {
    const day = dayKey();
    const today = await getToday(message.author.id, day);
    const { maxRoundsPerDay, maxProfitPerDay } = economy.casino;
    const { coinsPerMinute, maxMinutesPerDay } = economy.music;
    return message.reply({
      embeds: [
        new MessageEmbed()
          .setColor(ee.color)
          .setTitle("Missões de hoje")
          .setDescription("As moedas caem na conta assim que a missão é concluída. As missões mudam à meia-noite, no horário de Brasília.")
          .addFields(questsOfDay(day).map((quest) => ({
            name: quest.name,
            value: today?.claimedQuests?.includes(quest.id)
              ? `Concluída (+${coins(quest.reward)})`
              : `${Math.min(today?.[quest.counter] || 0, quest.goal)} de ${quest.goal}, vale ${coins(quest.reward)}`
          })))
          .addField(
            "Música hoje",
            `${Math.min(today?.musicMinutes || 0, maxMinutesPerDay)} de ${maxMinutesPerDay} minutos, cada um vale ${coins(coinsPerMinute)}\nConta quem ouve no canal de voz com o King, com o áudio ligado.`
          )
          .addField(
            "Cassino hoje",
            `${today?.casinoRounds || 0} de ${maxRoundsPerDay + (today?.extraRounds || 0)} rodadas\nLucro de ${coins(Math.max(0, today?.casinoProfit || 0))}, com limite de ${coins(maxProfitPerDay)}`
          )
          .setFooter(ee.footertext, ee.footericon)
      ]
    });
  }
};
