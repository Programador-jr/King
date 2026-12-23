const mongoose = require("mongoose");
const StatusHistory = require("../databases/statusHistory");
const { createExternalServices } = require("./externalServices");
const { buildHistory, createStatusRecorder, loadHistory } = require("./statusHistory");

const SHARD_READY = 0;
const MONGO_CONNECTED = 1;
const DAY_MS = 24 * 60 * 60 * 1000;

const isDatabaseOnline = () => mongoose.connection.readyState === MONGO_CONNECTED;

const toPing = (value) => (Number.isFinite(value) && value >= 0 ? Math.round(value) : null);

function formatUptime(totalSeconds) {
  const seconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days) return `${days}d ${hours}h`;
  if (hours) return `${hours}h ${minutes}min`;
  return `${minutes}min`;
}

/**
 * Monta apenas dados agregados. Nomes de servidores, enderecos dos nos Lavalink
 * e mensagens de erro nunca entram aqui porque a pagina e publica.
 */
function buildStatus(client, { averagePing24h = null, databaseOnline = true, uptime = process.uptime(), now = new Date() } = {}) {
  const shards = [...(client.ws?.shards?.values() || [])].map((shard) => ({
    id: shard.id,
    online: shard.status === SHARD_READY,
    ping: toPing(shard.ping),
  }));
  const lavalinkNodes = [...(client.lavalink?.manager?.nodeManager?.nodes?.values() || [])]
    .filter((node) => node?.connected).length;
  const gatewayOnline = shards.length > 0 && shards.every((shard) => shard.online);
  const musicOnline = lavalinkNodes > 0;

  return {
    status: gatewayOnline && musicOnline && databaseOnline ? "operational" : gatewayOnline || shards.some((shard) => shard.online) ? "degraded" : "outage",
    gateway: { online: gatewayOnline, ping: toPing(client.ws?.ping), averagePing24h: toPing(averagePing24h ?? NaN) },
    shards,
    music: { online: musicOnline, activeNodes: lavalinkNodes },
    database: { online: databaseOnline },
    uptimeSeconds: Math.floor(uptime),
    guildCount: client.guilds?.cache?.size || 0,
    updatedAt: now.toISOString(),
  };
}

async function getAveragePing24h(BotMetrics) {
  const [result] = await BotMetrics.aggregate([
    { $match: { createdAt: { $gte: new Date(Date.now() - DAY_MS) }, ping: { $gte: 0 } } },
    { $group: { _id: null, average: { $avg: "$ping" } } },
  ]);
  return result?.average ?? null;
}

/** A pagina e publica: as consultas ao banco sao reaproveitadas por um minuto. */
function createStatusProvider({
  client,
  BotMetrics,
  history = StatusHistory,
  databaseOnline = isDatabaseOnline,
  getServices = createExternalServices(),
  cacheMs = 60 * 1000,
  now = Date.now,
  logger = console,
}) {
  let stored = Promise.resolve([null, null]);
  let expiresAt = -Infinity;
  const orFallback = (promise, fallback) => promise.catch((error) => {
    logger.error("[dashboard][status] Falha ao ler metricas:", error?.message || error);
    return fallback;
  });
  return async function getStatus() {
    const online = databaseOnline();
    if (online && now() >= expiresAt) {
      expiresAt = now() + cacheMs;
      stored = Promise.all([
        orFallback(getAveragePing24h(BotMetrics), null),
        orFallback(loadHistory(history), null),
      ]);
    }
    const [[averagePing24h, days], services] = await Promise.all([stored, getServices()]);
    return {
      ...buildStatus(client, { averagePing24h, databaseOnline: online }),
      history: days || buildHistory([]),
      services,
    };
  };
}

/** Registra a cada minuto o que esta no ar. Confere a cada 15 segundos para nao pular nenhum minuto. */
function startStatusRecorder(client) {
  const record = createStatusRecorder({
    StatusHistory,
    check: () => {
      const status = buildStatus(client, { databaseOnline: isDatabaseOnline() });
      return { bot: true, discord: status.gateway.online, music: status.music.online, database: status.database.online };
    },
  });
  const run = () => record().catch((error) => console.error("[status] Falha ao registrar:", error?.message || error));
  run();
  return setInterval(run, 15 * 1000);
}

module.exports = { buildStatus, createStatusProvider, formatUptime, startStatusRecorder };
