// Sobe o dashboard/index.js de verdade: testar so o requestSecurity.js nao percebe se ele deixar de ser usado.
const assert = require("node:assert/strict");
const net = require("node:net");
const { after, before, test } = require("node:test");
const { Collection, PermissionsBitField } = require("discord.js");

const GUILD_ID = "123456789012345678";
const USER = { id: "42", username: "tester", discriminator: "0", avatar: null, guilds: [] };
const PUBLIC_ORIGIN = "https://painel.example";

const guildSettings = { prefix: "!" };
const auditEntries = [];
let server;
let baseUrl;

const query = (value) => {
  const chain = { sort: () => chain, limit: () => chain, lean: async () => value };
  return chain;
};

function stubModules() {
  require("../dashboard/sessionConfig").createDashboardSessionStore = () => undefined;

  const sessionPath = require.resolve("express-session");
  const realSession = require(sessionPath);
  const sessionWithLogin = (options) => {
    const middleware = realSession(options);
    return (req, res, next) => middleware(req, res, (error) => {
      if (!error && req.headers["x-test-login"]) req.session.passport = { user: USER };
      next(error);
    });
  };
  require.cache[sessionPath].exports = Object.assign(sessionWithLogin, realSession);

  const audit = require("../databases/dashboardAudit");
  audit.create = async (entry) => { auditEntries.push(entry); };
  audit.find = () => query([]);
}

function createClient() {
  const member = { permissions: new PermissionsBitField(PermissionsBitField.Flags.ManageGuild) };
  const guild = {
    id: GUILD_ID,
    name: "Reino",
    members: { cache: new Collection([[USER.id, member]]) },
    channels: { cache: new Collection(), fetch: async () => null },
    roles: { cache: new Collection() },
  };
  return {
    user: { id: "1", username: "King", displayAvatarURL: () => "/avatar.png" },
    guilds: { cache: new Collection([[GUILD_ID, guild]]) },
    users: { cache: new Collection() },
    channels: { cache: new Collection() },
    settings: {
      get: (_id, key) => (key ? guildSettings[key] : { ...guildSettings }),
      set: (_id, value, key) => { guildSettings[key] = value; },
      ensure: () => {},
    },
    commands: new Collection(),
    categories: [],
    distube: { getQueue: () => null },
  };
}

const freePort = () => new Promise((resolve, reject) => {
  const probe = net.createServer().once("error", reject);
  probe.listen(0, "127.0.0.1", () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
});

before(async () => {
  const port = await freePort();
  Object.assign(process.env, {
    NODE_ENV: "test",
    DASHBOARD_CLIENT_ID: "client",
    DASHBOARD_CLIENT_SECRET: "test-only",
    DASHBOARD_SESSION_SECRET: "test-session-secret-that-is-long-enough",
    DASHBOARD_PORT: String(port),
    DASHBOARD_DOMAIN: PUBLIC_ORIGIN,
    DASHBOARD_CALLBACK: `${PUBLIC_ORIGIN}/callback`,
    DASHBOARD_TRUST_PROXY: "0",
    TOPGG_WEBHOOK_AUTH: "",
  });
  stubModules();
  server = require("../dashboard/index.js")(createClient());
  if (!server.listening) await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${port}`;
});

after(() => new Promise((resolve) => {
  server.close(resolve);
  server.closeAllConnections();
}));

async function login() {
  const response = await fetch(`${baseUrl}/privacidade`, { headers: { "x-test-login": "1" } });
  const html = await response.text();
  assert.equal(response.status, 200);
  return {
    cookie: response.headers.get("set-cookie").split(";")[0],
    token: html.match(/data-csrf-token="([^"]*)"/)[1],
    html,
  };
}

const post = (path, { cookie, origin, body = {} }) => fetch(`${baseUrl}${path}`, {
  method: "POST",
  redirect: "manual",
  headers: { ...(cookie && { cookie }), ...(origin && { origin }) },
  body: new URLSearchParams(body),
});

test("o painel envia os cabecalhos de seguranca e nao cria sessao para visitantes", async () => {
  const response = await fetch(`${baseUrl}/privacidade`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-security-policy"), /frame-ancestors 'self'/);
  assert.equal(response.headers.get("x-powered-by"), null);
  // Com "no-referrer" os navegadores mandam "Origin: null" e nenhum formulario do painel funciona.
  assert.equal(response.headers.get("referrer-policy"), "same-origin");
  assert.equal(response.headers.get("set-cookie"), null);
});

test("salvar configuracoes exige o token CSRF e a mesma origem", async () => {
  const { cookie, token } = await login();
  const path = `/dashboard/${GUILD_ID}`;
  assert.ok(token);

  const missingToken = await post(path, { cookie, body: { prefix: "a" } });
  assert.equal(missingToken.status, 403);
  assert.equal((await missingToken.json()).error, "invalid_csrf_token");

  const otherSite = await post(path, { cookie, origin: "https://attacker.example", body: { prefix: "b", _csrf: token } });
  assert.equal(otherSite.status, 403);
  assert.equal((await otherSite.json()).error, "cross_origin_request");

  assert.equal(guildSettings.prefix, "!");
  assert.equal(auditEntries.length, 0);
});

test("o dominio configurado funciona mesmo atras de um proxy HTTPS nao declarado", async () => {
  const { cookie, token } = await login();
  const saved = await post(`/dashboard/${GUILD_ID}`, { cookie, origin: PUBLIC_ORIGIN, body: { prefix: "?", _csrf: token } });
  assert.notEqual(saved.status, 403);
  assert.equal(guildSettings.prefix, "?");
});

test("o botao Sair encerra a sessao, e um GET nao", async () => {
  const { cookie, html } = await login();
  assert.match(html, /<form method="POST" action="\/logout"/);
  const formToken = html.match(/name="_csrf" value="([^"]+)"/)[1];

  const viaLink = await fetch(`${baseUrl}/logout`, { headers: { cookie }, redirect: "manual" });
  assert.equal(viaLink.status, 404);

  const loggedOut = await post("/logout", { cookie, body: { _csrf: formToken } });
  assert.equal(loggedOut.status, 302);
  assert.equal(loggedOut.headers.get("location"), "/");
  assert.match(loggedOut.headers.get("set-cookie"), /connect\.sid=;/);

  // A sessao antiga deixou de existir, entao o mesmo token nao vale mais.
  assert.equal((await post("/logout", { cookie, body: { _csrf: formToken } })).status, 403);
});

test("alteracoes em excesso recebem 429", async () => {
  const responses = [];
  for (let index = 0; index < 61; index += 1) responses.push((await post("/dev/action", {})).status);
  assert.ok(responses.includes(403));
  assert.equal(responses.at(-1), 429);
});
