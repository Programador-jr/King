/** Dados do perfil mostrado no painel. As regras de compra e recompensa ficam em shop.js e economyProgress.js. */
const economy = require("../botconfig/economy.json");
const CasinoHistory = require("../databases/casinoHistory");
const UserCoins = require("../databases/kingcoin");
const { ShopItem, ShopPurchase } = require("../databases/shop");
const { getToday, questsOfDay } = require("./economyProgress");
const { renderProfileCard } = require("./profileCard");

const RANKING_SIZE = 25;
const MEMBERS_TIMEOUT_MS = 8000;
const GAMES = {
  blackjack: { label: "Blackjack", icon: "heart" },
  minas: { label: "Minas", icon: "bomb" },
  roleta: { label: "Roleta", icon: "bullseye" },
  slots: { label: "Caça-níqueis", icon: "gem" },
  caraoucoroa: { label: "Cara ou coroa", icon: "coins" },
  jogodavelha: { label: "Jogo da velha", icon: "hashtag" },
  ppt: { label: "Pedra, papel e tesoura", icon: "hand-scissors" },
};

/** Nome e foto para mostrar em uma lista. Com still, a foto vem parada e em PNG. */
async function describePerson(client, id, { still = false } = {}) {
  const user = client.users.cache.get(id) || await client.users.fetch(id).catch(() => null);
  return {
    id,
    name: user?.globalName || user?.username || "Usuário desconhecido",
    avatar: user?.displayAvatarURL({ size: 256, ...(still && { extension: "png", forceStatic: true }) }) || "https://cdn.discordapp.com/embed/avatars/0.png",
  };
}

/** Posição de quem tem este saldo; memberIds restringe a um servidor. */
const findPosition = async (coins, memberIds) => 1 + await UserCoins.countDocuments({
  coins: { $gt: coins }, ...(memberIds && { userId: { $in: memberIds } }),
});

const goal = ({ id, name, description, reward, goal: target }, current, done) => ({
  id, name, description, reward, target, current: done ? target : Math.min(Math.max(0, current || 0), target), done,
});

const listAchievements = (wallet) => economy.achievements.map((item) => goal(item, wallet?.stats?.[item.stat], Boolean(wallet?.achievements?.includes(item.id))));

/** Jogos do mais ao menos jogado e o resumo do cassino. Partidas bloqueadas ou canceladas não contam. */
async function getGameStats(userId, wallet) {
  const casinoGames = await CasinoHistory.aggregate([
    { $match: { userId, outcome: { $in: ["win", "loss", "push"] } } },
    { $group: {
      _id: "$game",
      rounds: { $sum: 1 },
      wins: { $sum: { $cond: [{ $eq: ["$outcome", "win"] }, 1, 0] } },
      bet: { $sum: "$bet" },
      net: { $sum: "$netChange" },
      best: { $max: "$netChange" },
    } },
  ]);
  const otherGames = Object.entries(wallet?.stats?.games || {}).map(([id, rounds]) => ({ _id: id, rounds }));
  const total = (key) => casinoGames.reduce((sum, item) => sum + item[key], 0);
  return {
    games: [...casinoGames, ...otherGames].filter(({ rounds }) => rounds > 0).sort((a, b) => b.rounds - a.rounds)
      .map(({ _id, rounds, wins }) => ({ ...(GAMES[_id] || { label: _id, icon: "gamepad" }), rounds, wins })),
    casino: { rounds: total("rounds"), wins: total("wins"), bet: total("bet"), net: total("net"), best: Math.max(0, ...casinoGames.map(({ best }) => best)) },
  };
}

/** O que qualquer pessoa logada pode ver. Devolve null para quem não tem carteira. */
async function getPublicProfile(userId) {
  const wallet = await UserCoins.findOne({ userId }).lean();
  if (!wallet) return null;
  return { wallet, position: await findPosition(wallet.coins), achievements: listAchievements(wallet) };
}

/** Metas do dia, só para a própria pessoa. */
async function getDailyGoals(userId) {
  const today = await getToday(userId);
  const { maxRoundsPerDay, maxProfitPerDay } = economy.casino;
  return {
    quests: questsOfDay().map((quest) => goal(quest, today?.[quest.counter], Boolean(today?.claimedQuests?.includes(quest.id)))),
    music: { minutes: today?.musicMinutes || 0, ...economy.music },
    casino: {
      rounds: today?.casinoRounds || 0,
      maxRounds: maxRoundsPerDay + (today?.extraRounds || 0),
      profit: Math.max(0, today?.casinoProfit || 0),
      maxProfit: maxProfitPerDay,
    },
  };
}

/** Os mais ricos de todos, ou só de um servidor. */
async function getRanking(userId, memberIds = null) {
  const scope = memberIds ? { userId: { $in: memberIds } } : {};
  const [rows, me] = await Promise.all([
    UserCoins.find(scope).sort({ coins: -1 }).limit(RANKING_SIZE).lean(),
    UserCoins.findOne({ userId }).lean(),
  ]);
  return { rows, me: me && { ...me, position: await findPosition(me.coins, memberIds) } };
}

/** O Discord limita o pedido da lista de membros, então ela só é buscada quando o cache está incompleto. */
async function listMemberIds(guild) {
  const { cache } = guild.members;
  if (cache.size < (guild.memberCount || 0)) await guild.members.fetch({ time: MEMBERS_TIMEOUT_MS }).catch(() => {});
  return [...cache.keys()];
}

/** Servidores em que a pessoa e o bot estão. A lista da sessão pode estar velha, por isso o membro é conferido. */
async function listSharedGuilds(client, user) {
  const known = (user.guilds || []).map(({ id }) => client.guilds.cache.get(id)).filter(Boolean);
  const members = await Promise.all(known.map((guild) => guild.members.cache.get(user.id) || guild.members.fetch(user.id).catch(() => null)));
  return known.filter((_guild, index) => members[index]);
}

const listGuildsWithRoles = async (guilds) => {
  const selling = new Set(await ShopItem.distinct("guildId", { guildId: { $in: guilds.map(({ id }) => id) } }));
  return guilds.filter(({ id }) => selling.has(id));
};

const listBoughtRoles = (userId) => ShopPurchase.find({ userId, roleId: { $ne: null } }).sort({ createdAt: -1 }).limit(50).lean();

/** Cartão do perfil da pessoa para enviar no Discord. */
async function getProfileCard(client, userId) {
  const [person, profile] = await Promise.all([describePerson(client, userId, { still: true }), getPublicProfile(userId)]);
  return renderProfileCard({ ...person, wallet: profile?.wallet, position: profile?.position });
}

module.exports = {
  describePerson, getDailyGoals, getGameStats, getProfileCard, getPublicProfile, getRanking, listBoughtRoles, listGuildsWithRoles, listMemberIds, listSharedGuilds,
};
