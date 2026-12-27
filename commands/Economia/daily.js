const Discord = require("discord.js");
const ee = require("../../botconfig/embed.json");
const emojis = require("../../botconfig/emojis.json");
const UserCoins = require("../../databases/kingcoin");
const { createVoteButtons } = require("../../handlers/voteReminder");
const { announceRewards, getDailyReward, recordProgress } = require("../../handlers/economyProgress");

const COOLDOWN_MS = 24 * 60 * 60 * 1000;
/** Passando disso desde o último resgate, a sequência recomeça. */
const STREAK_WINDOW_MS = 2 * COOLDOWN_MS;

const announceProgress = async (message) => announceRewards(
  message.channel,
  message.author.id,
  await recordProgress(message.author.id, { today: { dailyClaims: 1 } })
);

/** Dias perdidos desde o último resgate: 0 enquanto a sequência ainda está de pé. */
const countMissedDays = (elapsed) => (elapsed < STREAK_WINDOW_MS ? 0 : Math.floor((elapsed - STREAK_WINDOW_MS) / COOLDOWN_MS) + 1);

module.exports = {
  name: "daily",
  category: "Economia",
  description: "Receba sua recompensa diária de King Coins.",
  aliases: ["diario", "daily", "claim"],
  run: async (client, message, args, default_prefix) => {
    const userId = message.author.id;

    let userData = await UserCoins.findOne({ userId });

    if (!userData) {
      const amount = getDailyReward(1);
      userData = await UserCoins.create({ userId, coins: amount, lastDaily: new Date(), totalEarned: amount, stats: { dailyStreak: 1 } });
      
      const embed = new Discord.MessageEmbed()
        .setColor(ee.color)
        .setAuthor(`${message.author.tag}`, message.author.displayAvatarURL({ dynamic: true, size: 2048 }))
        .setTitle(`${emojis.King_Coin} Bem-vindo ao King Coin!`)
        .setDescription(`Você recebeu **${amount}** ${emojis.King_Coin} como bônus de boas-vindas!`)
        .addField("Saldo Atual", `**${amount}** ${emojis.King_Coin}`, true)
        .setFooter(ee.footertext, ee.footericon);

      await message.reply({ embeds: [embed], components: await createVoteButtons(client, userId) });
      return announceProgress(message);
    }

    const now = new Date();
    const lastDaily = userData.lastDaily ? new Date(userData.lastDaily) : null;
    
    if (lastDaily && (now - lastDaily) < COOLDOWN_MS) {
      const remainingMs = COOLDOWN_MS - (now - lastDaily);
      const hours = Math.floor(remainingMs / (1000 * 60 * 60));
      const minutes = Math.floor((remainingMs % (1000 * 60 * 60)) / (1000 * 60));

      const embed = new Discord.MessageEmbed()
        .setColor(ee.wrongcolor)
        .setAuthor(`${message.author.tag}`, message.author.displayAvatarURL({ dynamic: true, size: 2048 }))
        .setTitle("⏰ Recompensa em cooldown")
        .setDescription(`Você já reivindicou sua recompensa diária!\n\nTente novamente em **${hours}h ${minutes}m**`)
        .setFooter(ee.footertext, ee.footericon);

      return message.reply({ embeds: [embed], components: await createVoteButtons(client, userId) });
    }

    const previousStreak = userData.stats?.dailyStreak || 1;
    const missedDays = lastDaily ? countMissedDays(now - lastDaily) : 0;
    // Só gasta proteções quando elas cobrem todos os dias perdidos e há uma sequência para salvar.
    const usedShields = missedDays && previousStreak > 1 && (userData.streakShields || 0) >= missedDays ? missedDays : 0;
    const streak = lastDaily && (!missedDays || usedShields) ? previousStreak + 1 : 1;
    const amount = getDailyReward(streak);
    // O lastDaily no filtro impede que dois resgates simultâneos paguem duas vezes.
    const updated = await UserCoins.findOneAndUpdate(
      { userId, lastDaily: userData.lastDaily ?? null },
      {
        $inc: { coins: amount, totalEarned: amount, ...(usedShields && { streakShields: -usedShields }) },
        $set: { lastDaily: now, "stats.dailyStreak": streak }
      },
      { returnDocument: "after" }
    );
    if (!updated) return message.reply({ content: "Sua recompensa de hoje já foi resgatada." });

    const newBalance = updated.coins;

    const embed = new Discord.MessageEmbed()
      .setColor(ee.color)
      .setAuthor(`${message.author.tag}`, message.author.displayAvatarURL({ dynamic: true, size: 2048 }))
      .setTitle(`Recompensa Diária!`)
      .setDescription(`Você recebeu **${amount}** ${emojis.King_Coin}!`)
      .addField("Novo Saldo", `**${newBalance.toLocaleString("pt-BR")}** ${emojis.King_Coin}`, true)
      .addField("Sequência", `**${streak}** ${streak === 1 ? "dia" : "dias"}`, true)
      .addField("Amanhã", `**${getDailyReward(streak + 1)}** ${emojis.King_Coin}`, true)
      .setFooter(ee.footertext, ee.footericon);

    if (usedShields) {
      embed.addField("Sequência protegida", `Você usou **${usedShields}** ${usedShields === 1 ? "proteção" : "proteções"}. Restam **${updated.streakShields || 0}**.`, false);
    }

    await message.reply({ embeds: [embed], components: await createVoteButtons(client, userId) });
    return announceProgress(message);
  }
};