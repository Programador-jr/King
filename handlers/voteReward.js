const Discord = require("discord.js");
const VoteReward = require("../databases/voteReward");
const UserCoins = require("../databases/kingcoin");
const { recordProgress } = require("./economyProgress");
const ee = require("../botconfig/embed.json");
const emojis = require("../botconfig/emojis.json");

const VOTE_COOLDOWN_MS = 12 * 60 * 60 * 1000;
const BASE_REWARD = parseInt(process.env.TOPGG_VOTE_REWARD) || 500;
const LOG_CHANNEL_ID = process.env.TOPGG_VOTE_LOG_CHANNEL_ID;

/** Votos da v1 trazem um ID proprio; na v0 so o intervalo de 12h identifica um reenvio. */
async function findBlockingVote({ voteId, userId }) {
  if (voteId) {
    return (await VoteReward.findOne({ voteId })) ? { reason: "duplicate" } : null;
  }
  const lastVote = await VoteReward.findOne({ userId }).sort({ votedAt: -1 });
  if (!lastVote) return null;
  const elapsed = Date.now() - new Date(lastVote.votedAt).getTime();
  if (elapsed >= VOTE_COOLDOWN_MS) return null;
  return { reason: "cooldown", remainingHours: Math.ceil((VOTE_COOLDOWN_MS - elapsed) / (1000 * 60 * 60)) };
}

/** Grava o voto e credita a recompensa uma unica vez. Lanca erro se o banco falhar, para o Top.gg reenviar. */
async function handleVote({ voteId = null, userId, botId, isWeekend = false, votedAt = new Date() }) {
  const blocked = await findBlockingVote({ voteId, userId });
  if (blocked) {
    console.log(`[VoteReward] Voto de ${userId} ignorado: ${blocked.reason}`);
    return { success: false, ...blocked };
  }

  const reward = isWeekend ? BASE_REWARD * 2 : BASE_REWARD;
  const weekendBonus = isWeekend ? BASE_REWARD : 0;

  // O registro vem antes das moedas: o indice unico impede que dois envios simultaneos paguem duas vezes.
  let record;
  try {
    record = await VoteReward.create({
      ...(voteId && { voteId }),
      userId,
      votedAt,
      isWeekend,
      rewardGiven: reward,
      botId,
    });
  } catch (error) {
    if (error?.code === 11000) return { success: false, reason: "duplicate" };
    throw error;
  }

  try {
    await UserCoins.updateOne({ userId }, { $inc: { coins: reward, totalEarned: reward } }, { upsert: true });
  } catch (error) {
    // Sem isto o reenvio seria tratado como repetido e o usuario ficaria sem as moedas.
    await VoteReward.deleteOne({ _id: record._id }).catch(() => {});
    throw error;
  }

  console.log(`[VoteReward] Usuário ${userId} recebeu ${reward} King Coins! (isWeekend: ${isWeekend})`);
  await recordProgress(userId, { today: { votes: 1 } });
  return { success: true, reward, weekendBonus, isWeekend, userId, botId };
}

async function sendVoteLog(client, voteResult) {
  try {
    const channel = await client.channels.fetch(LOG_CHANNEL_ID);
    if (!channel) {
      console.log(`[VoteLog] Canal ${LOG_CHANNEL_ID} não encontrado!`);
      return;
    }

    const discordUser = await client.users.fetch(voteResult.userId).catch(() => null);
    const username = discordUser ? discordUser.tag : `Desconhecido (${voteResult.userId})`;

    const embed = new Discord.MessageEmbed()
      .setColor(ee.color)
      .setTitle("🗳️ Novo Voto!")
      .addField("Usuário", `${username}`, true)
      .addField("Recompensa", `**${voteResult.reward}** ${emojis.King_Coin}`, true)
     // .addField("Bônus Weekend", voteResult.isWeekend ? `✅ +${voteResult.weekendBonus} KC` : "❌ Não", true)
      .setTimestamp();

    await channel.send({ embeds: [embed] });
    console.log(`[VoteLog] Log enviado para o canal ${LOG_CHANNEL_ID}`);
  } catch (error) {
    console.error(`[VoteLog] Erro ao enviar log:`, error.message);
  }
}

async function getUserVoteCount(userId) {
  const count = await VoteReward.countDocuments({ userId });
  return count;
}

async function getLastVote(userId) {
  const vote = await VoteReward.findOne({ userId }).sort({ votedAt: -1 });
  return vote;
}

module.exports = {
  handleVote,
  sendVoteLog,
  getUserVoteCount,
  getLastVote,
  BASE_REWARD,
  VOTE_COOLDOWN_MS
};