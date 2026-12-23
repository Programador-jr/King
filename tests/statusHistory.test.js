const assert = require("node:assert/strict");
const { test } = require("node:test");
const { buildHistory, createStatusRecorder } = require("../dashboard/statusHistory");
const { createExternalServices } = require("../dashboard/externalServices");

const allUp = { bot: true, discord: true, music: true, database: true };

test("registra um minuto por vez e guarda na memoria enquanto o banco esta fora", async () => {
  const saved = [];
  let clock = new Date(2026, 1, 10, 12, 0, 5);
  let up = allUp;
  let fail = false;
  const record = createStatusRecorder({
    StatusHistory: { updateOne: async (filter, update) => { if (fail) throw new Error("mongo fora"); saved.push({ ...filter, ...update.$inc }); } },
    check: () => up,
    now: () => clock,
    logger: { error() {} },
  });
  const nextMinute = () => { clock = new Date(clock.getTime() + 60_000); };

  await record();
  await record();
  assert.deepEqual(saved, [{ day: "2026-02-10", "minutes.bot": 1, "minutes.discord": 1, "minutes.music": 1, "minutes.database": 1 }]);

  nextMinute();
  up = { ...allUp, music: false, database: false };
  await record();
  assert.equal(saved.length, 1);

  nextMinute();
  up = allUp;
  fail = true;
  await record();
  nextMinute();
  fail = false;
  await record();
  assert.deepEqual(saved[1], { day: "2026-02-10", "minutes.bot": 3, "minutes.discord": 3, "minutes.music": 2, "minutes.database": 2 });
});

test("o historico tem 90 dias e conta o bot desligado como queda", () => {
  const now = new Date(2026, 1, 10, 1, 40, 0);
  const history = buildHistory([
    { day: "2026-02-08", firstAt: new Date(2026, 1, 8, 23, 0, 0), minutes: { bot: 60, discord: 30, music: 0, database: 60 } },
    { day: "2026-02-10", firstAt: new Date(2026, 1, 10, 0, 50, 0), minutes: { bot: 50, discord: 50, music: 50, database: 50 } },
  ], now);
  const days = history.bot.days;
  assert.equal(days.length, 90);
  assert.equal(days.at(-1).day, "2026-02-10");
  assert.equal(days.at(-4).percent, null);
  // No primeiro dia so conta a partir do primeiro registro.
  assert.equal(days.at(-3).percent, 100);
  assert.equal(history.discord.days.at(-3).percent, 50);
  assert.deepEqual([days.at(-2).percent, days.at(-2).downMinutes], [0, 1440]);
  assert.equal(days.at(-1).percent, 50);
  assert.equal(history.bot.percent, (110 / 1600) * 100);
});

test("sem registros, todos os dias ficam sem dados", () => {
  const history = buildHistory([]);
  assert.equal(history.music.percent, null);
  assert.ok(history.music.days.every((day) => day.percent === null));
});

test("servicos de terceiros usam cache e uma falha nao derruba a pagina", async () => {
  let clock = 0;
  let calls = 0;
  const request = async (url) => {
    calls += 1;
    if (url.includes("discordstatus")) {
      return { ok: true, json: async () => ({ components: [{ name: "API", status: "operational" }, { name: "Gateway", status: "partial_outage" }] }) };
    }
    if (url.includes("spotify")) throw new Error("sem rede");
    return { status: url.includes("soundcloud") ? 503 : 403 };
  };
  const getServices = createExternalServices({ request, now: () => clock });
  const [services] = await Promise.all([getServices(), getServices()]);
  const states = Object.fromEntries(services.map(({ name, state }) => [name, state]));
  assert.equal(states["Discord (API)"], "operational");
  assert.equal(states["Discord (conexão)"], "degraded");
  assert.equal(states["Discord (voz)"], "unknown");
  assert.equal(states.YouTube, "reachable");
  assert.equal(states.Spotify, "outage");
  assert.equal(states.SoundCloud, "outage");
  const firstCalls = calls;
  await getServices();
  assert.equal(calls, firstCalls);
  clock = 5 * 60 * 1000;
  assert.equal(await getServices(), services);
  assert.equal(calls, firstCalls * 2);
});
