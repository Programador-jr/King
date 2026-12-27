const assert = require("node:assert/strict");
const { test } = require("node:test");
const { getApiToken, startTopggListing } = require("../handlers/topggListing");

const createClient = () => ({ guilds: { cache: { size: 29 } }, publishedCommands: [{ name: "play" }, { name: "dev" }] });
const mockFetch = (t, statusFor = () => 204) => {
  const calls = [];
  t.mock.method(console, "log", () => {});
  t.mock.method(console, "error", () => {});
  t.mock.method(globalThis, "fetch", async (url, { method, headers, body }) => {
    calls.push({ route: `${method} ${url.split("@me")[1]}`, auth: headers.Authorization, body: JSON.parse(body) });
    const status = statusFor(calls.length);
    return { ok: status < 300, status };
  });
  return calls;
};

test("envia servidores e comandos sem os internos, e só repete o que mudou", async (t) => {
  const calls = mockFetch(t);
  const client = createClient();
  const listing = startTopggListing(client, { token: "abc" });
  await listing.ready;
  assert.deepEqual(calls, [
    { route: "PATCH /metrics", auth: "Bearer abc", body: { server_count: 29 } },
    { route: "PUT /commands", auth: "Bearer abc", body: [{ name: "play" }] },
  ]);
  await listing.sync();
  assert.equal(calls.length, 2);
  client.guilds.cache.size = 30;
  await listing.sync();
  assert.deepEqual(calls[2].body, { server_count: 30 });
  listing.stop();
});

test("uma falha não derruba o bot e é tentada de novo", async (t) => {
  const calls = mockFetch(t, (count) => (count <= 2 ? 401 : 204));
  const listing = startTopggListing(createClient(), { token: "abc" });
  await listing.ready;
  await listing.sync();
  assert.equal(calls.length, 4);
  listing.stop();
});

test("sem token não envia nada", (t) => {
  const calls = mockFetch(t);
  assert.equal(startTopggListing(createClient(), { token: "" }), null);
  assert.equal(calls.length, 0);
});

test("aproveita o segredo dos votos só quando ele é um token da API", () => {
  assert.equal(getApiToken({ TOPGG_WEBHOOK_AUTH: "eyJa.b-1.c_2" }), "eyJa.b-1.c_2");
  assert.equal(getApiToken({ TOPGG_TOKEN: "novo", TOPGG_WEBHOOK_AUTH: "eyJa.b.c" }), "novo");
  for (const secret of ["whs_abc", "minha-senha", undefined]) assert.equal(getApiToken({ TOPGG_WEBHOOK_AUTH: secret }), null);
});
