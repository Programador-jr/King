const assert = require("node:assert/strict");
const { test } = require("node:test");
const { buildStatus, createStatusProvider, formatUptime } = require("../dashboard/status");

function fakeClient({ shardStatus = 0, ping = 41.6, connected = true } = {}) {
  return {
    ws: { ping, shards: new Map([[0, { id: 0, status: shardStatus, ping }]]) },
    guilds: { cache: new Map([["1", { name: "Servidor Secreto" }], ["2", { name: "Outro" }]]) },
    lavalink: { manager: { nodeManager: { nodes: new Map([["a", { id: "no-privado", connected, options: { host: "10.0.0.5" } }]]) } } },
  };
}

test("status publico traz so dados agregados", () => {
  const status = buildStatus(fakeClient(), { averagePing24h: 50.4, uptime: 90.9 });
  assert.equal(status.status, "operational");
  assert.deepEqual(status.gateway, { online: true, ping: 42, averagePing24h: 50 });
  assert.deepEqual(status.music, { online: true, activeNodes: 1 });
  assert.equal(status.guildCount, 2);
  assert.equal(status.uptimeSeconds, 90);
  assert.doesNotMatch(JSON.stringify(status), /Secreto|privado|10\.0\.0\.5/);
});

test("status reflete falhas no Lavalink e no gateway", () => {
  assert.equal(buildStatus(fakeClient({ connected: false })).status, "degraded");
  const offline = buildStatus(fakeClient({ shardStatus: 5, ping: -1 }));
  assert.equal(offline.status, "outage");
  assert.equal(offline.gateway.ping, null);
  assert.equal(buildStatus({}).status, "outage");
  assert.equal(buildStatus(fakeClient(), { databaseOnline: false }).status, "degraded");
});

test("a media do banco usa cache e uma falha nao derruba a pagina", async () => {
  let calls = 0;
  let clock = 0;
  const BotMetrics = { aggregate: async () => { calls += 1; if (calls === 2) throw new Error("mongo fora"); return [{ average: 30 }]; } };
  const history = { find: () => ({ lean: async () => [] }) };
  const getStatus = createStatusProvider({ client: fakeClient(), BotMetrics, history, databaseOnline: () => true, getServices: async () => [], now: () => clock, logger: { error() {} } });
  await Promise.all([getStatus(), getStatus()]);
  assert.equal((await getStatus()).gateway.averagePing24h, 30);
  assert.equal(calls, 1);
  clock = 60_000;
  assert.equal((await getStatus()).gateway.averagePing24h, null);
  assert.equal(calls, 2);
});

test("formatUptime mostra as duas maiores unidades", () => {
  assert.equal(formatUptime(59), "0min");
  assert.equal(formatUptime(3720), "1h 2min");
  assert.equal(formatUptime(93600), "1d 2h");
});
