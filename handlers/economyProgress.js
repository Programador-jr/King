/** Missões diárias, conquistas e limite diário do cassino. Valem em todos os servidores, como as King Coins. */
const { MessageEmbed } = require("discord.js");
const ee = require("../botconfig/embed.json");
const emojis = require("../botconfig/emojis.json");
const economy = require("../botconfig/economy.json");
const EconomyDaily = require("../databases/economyDaily");
const UserCoins = require("../databases/kingcoin");
const { recordGamePlayed } = require("./usage");

const DAY_MS = 24 * 60 * 60 * 1000;
/** Os dias passados ficam guardados para o gráfico de música do perfil. */
const HISTORY_DAYS = 60;
const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: economy.timeZone });
const coins = (amount) => `**${amount.toLocaleString("pt-BR")}** ${emojis.King_Coin}`;

/** Data no fuso configurado, como 2026-12-22. */
const dayKey = (date = new Date()) => dayFormat.format(date);

/** As missões giram pela lista: todos recebem as mesmas no mesmo dia. */
function questsOfDay(day = dayKey()) {
  const { quests, questsPerDay } = economy;
  const start = Math.floor(Date.parse(day) / DAY_MS) * questsPerDay;
  return Array.from({ length: Math.min(questsPerDay, quests.length) }, (_, index) => quests[(start + index) % quests.length]);
}

const retryOnDuplicate = (run) => run().catch((error) => {
  if (error?.code === 11000) return run();
  throw error;
});

const getToday = (userId, day = dayKey()) => EconomyDaily.findOne({ userId, day }).lean();

/** Minutos de música de cada um dos últimos dias, do mais antigo até hoje. */
async function getMusicHistory(userId) {
  const days = Array.from({ length: HISTORY_DAYS }, (_, index) => dayKey(new Date(Date.now() - (HISTORY_DAYS - 1 - index) * DAY_MS)));
  const rows = await EconomyDaily.find({ userId, day: { $gte: days[0] } }, { day: 1, musicMinutes: 1 }).lean();
  const minutes = new Map(rows.map((row) => [row.day, row.musicMinutes || 0]));
  return days.map((day) => ({ day, minutes: minutes.get(day) || 0 }));
}

const addToday = (userId, day, counters) => retryOnDuplicate(() => EconomyDaily.findOneAndUpdate(
  { userId, day },
  { $inc: counters, $setOnInsert: { expiresAt: new Date(Date.now() + HISTORY_DAYS * DAY_MS) } },
  { upsert: true, returnDocument: "after" },
).lean());

/** Rodadas extras de hoje. Passando do limite, o filtro não acha o documento e o índice único recusa outro. */
const addExtraRounds = (userId, amount) => retryOnDuplicate(() => EconomyDaily.updateOne(
  { userId, day: dayKey(), extraRounds: { $not: { $gt: economy.casino.maxExtraRoundsPerDay - amount } } },
  { $inc: { extraRounds: amount }, $setOnInsert: { expiresAt: new Date(Date.now() + HISTORY_DAYS * DAY_MS) } },
  { upsert: true },
));

/** Recompensa diária: o bônus cresce com a sequência até o limite, para quem volta sempre alcançar os itens mais caros. */
const getDailyReward = (streak) => {
  const { reward, streakBonus, maxStreakBonus } = economy.daily;
  return reward + Math.min(maxStreakBonus, streakBonus * (streak - 1));
};

/** Marca antes de pagar: dois eventos juntos nunca pagam a mesma missão duas vezes. */
async function payQuests(today) {
  const paid = [];
  for (const quest of questsOfDay(today.day)) {
    if ((today[quest.counter] || 0) < quest.goal || today.claimedQuests?.includes(quest.id)) continue;
    const claim = await EconomyDaily.updateOne(
      { _id: today._id, claimedQuests: { $ne: quest.id } },
      { $push: { claimedQuests: quest.id } },
    );
    if (!claim.modifiedCount) continue;
    try {
      await retryOnDuplicate(() => UserCoins.updateOne(
        { userId: today.userId },
        { $inc: { coins: quest.reward, totalEarned: quest.reward, "stats.quests": 1 } },
        { upsert: true },
      ));
    } catch (error) {
      await EconomyDaily.updateOne({ _id: today._id }, { $pull: { claimedQuests: quest.id } }).catch(() => {});
      throw error;
    }
    paid.push(quest);
  }
  return paid;
}

async function payAchievements(userId) {
  const user = await UserCoins.findOne({ userId }).lean();
  const paid = [];
  for (const achievement of economy.achievements) {
    if ((user?.stats?.[achievement.stat] || 0) < achievement.goal || user.achievements?.includes(achievement.id)) continue;
    const unlocked = await UserCoins.updateOne(
      { userId, achievements: { $ne: achievement.id } },
      { $push: { achievements: achievement.id }, $inc: { coins: achievement.reward, totalEarned: achievement.reward } },
    );
    if (unlocked.modifiedCount) paid.push(achievement);
  }
  return paid;
}

/**
 * Soma os contadores do dia e os permanentes e paga o que foi completado.
 * Nunca lança erro: quem chama já concluiu a ação principal.
 */
async function recordProgress(userId, { today = {}, stats = {} } = {}) {
  const rewards = { quests: [], achievements: [] };
  try {
    if (Object.keys(stats).length) {
      const increments = Object.fromEntries(Object.entries(stats).map(([name, amount]) => [`stats.${name}`, amount]));
      await retryOnDuplicate(() => UserCoins.updateOne({ userId }, { $inc: increments }, { upsert: true }));
    }
    if (Object.keys(today).length) rewards.quests = await payQuests(await addToday(userId, dayKey(), today));
    rewards.achievements = await payAchievements(userId);
  } catch (error) {
    console.error("[Economia] Falha ao registrar o progresso:", error?.message || error);
  }
  return rewards;
}

/** Conta uma partida de um jogo sem aposta, para o perfil e para o painel dev. */
const recordGame = (userId, game) => {
  recordGamePlayed(userId, game);
  return recordProgress(userId, { stats: { [`games.${game}`]: 1 } });
};

/** Paga os minutos de música até o limite do dia. Os minutos além dele ainda contam para missões e conquistas. */
async function recordMusicMinutes(userId, minutes) {
  try {
    const { coinsPerMinute, maxMinutesPerDay } = economy.music;
    const today = await addToday(userId, dayKey(), { musicMinutes: minutes });
    const paidMinutes = Math.min(today.musicMinutes, maxMinutesPerDay) - Math.min(today.musicMinutes - minutes, maxMinutesPerDay);
    const reward = paidMinutes * coinsPerMinute;
    await retryOnDuplicate(() => UserCoins.updateOne(
      { userId },
      { $inc: { coins: reward, totalEarned: reward, "stats.musicMinutes": minutes } },
      { upsert: true },
    ));
    await payQuests(today);
    await payAchievements(userId);
    return reward;
  } catch (error) {
    console.error("[Economia] Falha ao pagar os minutos de música:", error?.message || error);
    return 0;
  }
}

/** Soma moedas ganhas. Devolve quanto foi pago: 0 quando o banco falha, porque a partida já terminou. */
async function payCoins(userId, amount) {
  try {
    await retryOnDuplicate(() => UserCoins.updateOne({ userId }, { $inc: { coins: amount, totalEarned: amount } }, { upsert: true }));
    return amount;
  } catch (error) {
    console.error("[Economia] Falha ao pagar moedas:", error?.message || error);
    return 0;
  }
}

/** Paga um acerto do Adivinhe a música ou do treino do quiz. Devolve quanto foi pago: 0 depois do limite de acertos do dia. */
async function payGuess(userId, amount, maxPaidPerDay) {
  try {
    const today = await addToday(userId, dayKey(), { guesses: 1 });
    return today.guesses > maxPaidPerDay ? 0 : await payCoins(userId, amount);
  } catch (error) {
    console.error("[Economia] Falha ao pagar o acerto:", error?.message || error);
    return 0;
  }
}

const recordCasinoRound = (userId, { game, outcome, netChange = 0 }) => {
  const won = outcome === "win" ? 1 : 0;
  const isBlackjack = game === "blackjack";
  return recordProgress(userId, {
    today: { casinoRounds: 1, casinoWins: won, casinoProfit: netChange, ...(isBlackjack && { blackjackRounds: 1 }) },
    stats: { casinoWins: won, ...(isBlackjack && { blackjackWins: won }) },
  });
};

/** "rounds", "profit" ou null quando ainda dá para jogar hoje. */
async function getCasinoLimitReached(userId) {
  const today = await getToday(userId);
  if (!today) return null;
  if (today.casinoRounds >= economy.casino.maxRoundsPerDay + (today.extraRounds || 0)) return "rounds";
  return today.casinoProfit >= economy.casino.maxProfitPerDay ? "profit" : null;
}

const rewardLines = ({ quests, achievements }) => [
  ...quests.map((quest) => `Missão concluída: **${quest.name}** (+${coins(quest.reward)})`),
  ...achievements.map((item) => `Conquista desbloqueada: **${item.name}** (+${coins(item.reward)})`),
];

/** Avisa no canal o que foi completado. Sem nada novo, não envia nada. */
async function announceRewards(channel, userId, rewards) {
  const lines = rewardLines(rewards);
  if (!lines.length || !channel?.send) return;
  await channel.send({
    embeds: [new MessageEmbed().setColor(ee.color).setDescription([`<@${userId}>`, ...lines].join("\n"))],
  }).catch(() => {});
}

module.exports = {
  addExtraRounds,
  announceRewards,
  coins,
  dayKey,
  getDailyReward,
  getCasinoLimitReached,
  getMusicHistory,
  getToday,
  payCoins,
  payGuess,
  questsOfDay,
  recordCasinoRound,
  recordGame,
  recordMusicMinutes,
  recordProgress,
};
