const assert = require("node:assert/strict");
const http = require("node:http");
const express = require("express");
const { after, test } = require("node:test");
const DashboardAudit = require("../databases/dashboardAudit");
const { createDashboardAudit, diffSettings, presentAuditEntries, truncateIp } = require("../dashboard/auditLog");

const GUILD = "123456789012345678";
const HOOK = "https://discord.com/api/webhooks/1/segredo";
const servers = [];
after(() => servers.forEach((server) => server.close()));

async function start({ settings = {}, user = { id: "42", username: "king" }, save } = {}) {
  const saved = [];
  const waiters = [];
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = user;
    req.isAuthenticated = () => Boolean(user);
    next();
  });
  app.use(createDashboardAudit({
    getSettings: () => settings,
    save: save || (async (entry) => { saved.push(entry); }),
    logger: { error: (...args) => waiters.push(args) },
  }));
  app.post("/dashboard/:guildID", (req, res) => { Object.assign(settings, req.body); res.send("ok"); });
  app.post("/dashboard/:guildID/automod", (req, res) => {
    Object.assign(settings, req.body);
    res.redirect("/dashboard?error=negado");
  });
  app.post("/dashboard/:guildID/settings/autoplay", (_req, res) => res.json({ success: false }));
  app.post("/api/tickets/:guildID/update-panel", (req, res) => {
    settings.ticketPanels[0] = { ...settings.ticketPanels[0], title: req.body.title };
    res.json({ ok: true });
  });
  app.post("/api/queue/:guildID/control", (_req, res) => res.json({ ok: true }));
  app.post("/dev/action", (_req, res) => res.redirect("/dev?success=1"));
  app.post("/webhooks/topgg", (_req, res) => res.sendStatus(204));
  app.get("/dashboard/:guildID", (_req, res) => res.send("ok"));
  const server = http.createServer(app);
  servers.push(server);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const send = async (path, body = {}, method = "POST") => {
    const response = await fetch(base + path, {
      method, redirect: "manual",
      headers: { "content-type": "application/json" },
      body: method === "GET" ? undefined : JSON.stringify(body),
    });
    await response.text();
    await new Promise((resolve) => setTimeout(resolve, 20));
    return response;
  };
  return { saved, send, errors: waiters };
}

test("registra antes e depois sem expor webhooks", async () => {
  const { saved, send } = await start({ settings: { prefix: "!", djroles: [] } });
  await send(`/dashboard/${GUILD}`, { prefix: "?", moderationLogWebhook: HOOK, djroles: [] });
  assert.equal(saved.length, 1);
  assert.equal(saved[0].userId, "42");
  assert.equal(saved[0].guildId, GUILD);
  assert.equal(saved[0].ip, "127.0.0.0");
  assert.deepEqual(saved[0].changes, [
    { field: "prefix", before: "!", after: "?" },
    { field: "moderationLogWebhook", before: null, after: "[oculto]" },
  ]);
  assert.equal(JSON.stringify(saved).includes("segredo"), false);
});

test("ignora leitura, envio sem mudanca, falhas, webhook externo e visitante sem login", async () => {
  const { saved, send } = await start({ settings: { prefix: "!" } });
  await send(`/dashboard/${GUILD}`, {}, "GET");
  await send(`/dashboard/${GUILD}`, { prefix: "!" });
  await send(`/dashboard/${GUILD}/automod`, { automodEnabled: true });
  await send(`/dashboard/${GUILD}/settings/autoplay`);
  await send("/webhooks/topgg");
  assert.deepEqual(saved, []);

  const anonymous = await start({ user: null });
  await anonymous.send(`/dashboard/${GUILD}`, { prefix: "?" });
  assert.deepEqual(anonymous.saved, []);
});

test("compara paineis de ticket mesmo quando sao alterados no proprio objeto", async () => {
  const { saved, send } = await start({ settings: { ticketPanels: [{ id: "p1", title: "Antigo" }] } });
  await send(`/api/tickets/${GUILD}/update-panel`, { panelId: "p1", title: "Novo" });
  assert.deepEqual(saved[0].changes, [{ field: "ticketPanels.p1.title", before: "Antigo", after: "Novo" }]);
  assert.deepEqual(saved[0].details, [{ field: "panelId", value: "p1" }]);
});

test("registra acoes da fila e da area Dev so com os campos previstos", async () => {
  const { saved, send } = await start();
  await send(`/api/queue/${GUILD}/control`, { action: "skip", _csrf: "abc" });
  await send("/dev/action", { action: "addkc", targetId: "7", amount: 10 });
  assert.deepEqual(saved[0].details, [{ field: "action", value: "skip" }]);
  assert.equal(saved[1].guildId, null);
  assert.deepEqual(saved[1].details.map((item) => item.value), ["addkc", "7", "10"]);
});

test("falha ao salvar a auditoria nao afeta a resposta", async () => {
  const { send, errors } = await start({ save: async () => { throw new Error("mongo fora"); } });
  const response = await send(`/dashboard/${GUILD}`, { prefix: "?" });
  assert.equal(response.status, 200);
  assert.equal(errors.length, 1);
});

test("truncateIp remove a parte que identifica o aparelho", () => {
  assert.equal(truncateIp("203.0.113.77"), "203.0.113.0");
  assert.equal(truncateIp("::ffff:203.0.113.77"), "203.0.113.0");
  assert.equal(truncateIp("2001:db8:abcd:12::1"), "2001:db8:abcd::");
  assert.equal(truncateIp("::1"), "0:0:0::");
  assert.equal(truncateIp("invalido"), null);
});

test("diffSettings esconde webhooks aninhados e estado interno, e limita o tamanho", () => {
  const changes = diffSettings({ tickets: {} }, {
    tickets: { 1: {} },
    ticketPanels: [{ id: "p", logs: { open: { webhookUrl: HOOK } } }],
    ticketWelcomeEmbed: { description: `${HOOK} ${"a".repeat(500)}` },
  });
  assert.deepEqual(changes.map((change) => change.field), ["ticketPanels.p.logs", "ticketWelcomeEmbed"]);
  assert.equal(JSON.stringify(changes).includes("segredo"), false);
  assert.ok(changes[1].after.length <= 300);
});

test("presentAuditEntries troca IDs por nomes do servidor", () => {
  const guild = { name: "Reino", roles: { cache: new Map([[GUILD, { name: "DJ" }]]) }, channels: { cache: new Map() } };
  const [entry] = presentAuditEntries([{ guildId: "1", changes: [{ field: "djroles", before: null, after: GUILD }] }], () => guild);
  assert.equal(entry.guildName, "Reino");
  assert.deepEqual(entry.changes[0], { field: "Cargos de DJ", before: null, after: "@DJ" });
});

test("a colecao expira os registros em 90 dias", () => {
  const ttl = DashboardAudit.schema.indexes().find(([, options]) => options.expireAfterSeconds);
  assert.deepEqual(ttl[0], { createdAt: 1 });
  assert.equal(ttl[1].expireAfterSeconds, 90 * 24 * 60 * 60);
});
