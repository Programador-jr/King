const SHARD_READY = 0;
const DAY_MS = 24 * 60 * 60 * 1000;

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
function buildStatus(client, { averagePing24h = null, uptime = process.uptime(), now = new Date() } = {}) {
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
    status: gatewayOnline && musicOnline ? "operational" : gatewayOnline || shards.some((shard) => shard.online) ? "degraded" : "outage",
    gateway: { online: gatewayOnline, ping: toPing(client.ws?.ping), averagePing24h: toPing(averagePing24h ?? NaN) },
    shards,
    music: { online: musicOnline, activeNodes: lavalinkNodes },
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

/** A pagina e publica: a media do banco e reaproveitada por um minuto. */
function createStatusProvider({ client, BotMetrics, cacheMs = 60 * 1000, now = Date.now, logger = console }) {
  let average = Promise.resolve(null);
  let expiresAt = -Infinity;
  return async function getStatus() {
    if (now() >= expiresAt) {
      expiresAt = now() + cacheMs;
      average = getAveragePing24h(BotMetrics).catch((error) => {
        logger.error("[dashboard][status] Falha ao ler metricas:", error?.message || error);
        return null;
      });
    }
    return buildStatus(client, { averagePing24h: await average });
  };
}

module.exports = { buildStatus, createStatusProvider, formatUptime };
