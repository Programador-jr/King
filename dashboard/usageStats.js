const CasinoHistory = require("../databases/casinoHistory");
const UsageEvent = require("../databases/usageEvent");

const HOUR_MS = 60 * 60 * 1000;
const TOP = 10;

const groupByName = (nameField, devIds) => ({
  $group: {
    _id: nameField,
    count: { $sum: 1 },
    devCount: { $sum: { $cond: [{ $in: ["$userId", devIds] }, 1, 0] } },
    users: { $addToSet: "$userId" },
  },
});

const byCount = (a, b) => b.count - a.count;
/** Pessoas de fora da equipe, para a pergunta "alguém além de mim usa?". */
const countOthers = (rows, devIds) => new Set(rows.flatMap(({ users }) => users).filter((id) => !devIds.includes(id))).size;
const toChart = (rows) => [...rows].sort(byCount).slice(0, TOP).map(({ _id, count, devCount }) => ({ name: _id, others: count - devCount, devs: devCount }));
const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);

/** Uso do bot no período, separando a equipe das outras pessoas. */
async function getUsageStats({ devIds, days = 30, now = Date.now() }) {
  const since = new Date(now - days * 24 * HOUR_MS);
  const [commands, otherGames, casinoGames, guildIds, slashCount, lastHour, first] = await Promise.all([
    UsageEvent.aggregate([{ $match: { type: "command", createdAt: { $gte: since } } }, groupByName("$name", devIds)]),
    UsageEvent.aggregate([{ $match: { type: "game", createdAt: { $gte: since } } }, groupByName("$name", devIds)]),
    CasinoHistory.aggregate([
      { $match: { createdAt: { $gte: since }, outcome: { $in: ["win", "loss", "push"] } } },
      groupByName("$game", devIds),
    ]),
    UsageEvent.distinct("guildId", { type: "command", createdAt: { $gte: since }, guildId: { $ne: null } }),
    UsageEvent.countDocuments({ type: "command", source: "slash", createdAt: { $gte: since } }),
    UsageEvent.countDocuments({ type: "command", createdAt: { $gte: new Date(now - HOUR_MS) } }),
    UsageEvent.findOne().sort({ createdAt: 1 }).lean(),
  ]);
  const games = [...casinoGames, ...otherGames];
  return {
    days,
    trackedSince: first?.createdAt || null,
    commands: { total: sum(commands, "count"), devs: sum(commands, "devCount"), slash: slashCount, others: countOthers(commands, devIds), guilds: guildIds.length, lastHour, top: toChart(commands) },
    games: { total: sum(games, "count"), devs: sum(games, "devCount"), others: countOthers(games, devIds), top: toChart(games) },
  };
}

module.exports = { getUsageStats };
