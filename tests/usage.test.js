const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Collection } = require("discord.js");
const CasinoHistory = require("../databases/casinoHistory");
const GuildStats = require("../databases/infos");
const BotBan = require("../databases/botBan");
const UsageEvent = require("../databases/usageEvent");
const { commandName } = require("../handlers/usage");
const { getUsageStats } = require("../dashboard/usageStats");

const createClient = (ran) => {
  const play = { name: "play", run: async () => { ran.push("prefix"); } };
  return {
    user: { id: "999" },
    config: { prefix: "!" },
    commands: new Collection([["play", play]]),
    aliases: new Collection([["p", "play"]]),
    slashCommands: new Collection([["musicplay", { name: "play", runSlash: async () => { ran.push("slash"); } }]]),
    settings: { ensure() {}, get: (_id, key) => (key === "prefix" ? "!" : undefined) },
    allEmojis: { x: "x" },
    cooldowns: new Collection(),
  };
};

test("apelidos e / contam como o mesmo comando, e playlists não viram play", () => {
  const client = createClient([]);
  client.aliases.set("tocar", "play");
  assert.equal(commandName(client, "p"), "play");
  assert.equal(commandName(client, "play", "music"), "play");
  assert.equal(commandName(client, "tocar", "playlist"), "playlist tocar");
  assert.equal(commandName(client, "apelar", "moderacao"), "apelar");
});

test("comandos por / e por prefixo são contados para qualquer pessoa", async (t) => {
  const events = [];
  const totals = [];
  const ran = [];
  t.mock.method(UsageEvent, "create", async (event) => { events.push(event); });
  t.mock.method(GuildStats, "findByIdAndUpdate", async (_id, update) => { totals.push(update.$inc); });
  t.mock.method(BotBan, "findOne", () => ({ lean: async () => null, then: (done) => done(null) }));
  const client = createClient(ran);

  await require("../events/guild/interactionCreate")(client, {
    user: { id: "1" }, guildId: "10", channelId: "20", commandName: "music", options: { getSubcommand: () => "play" }, customId: "",
    isModalSubmit: () => false, isButton: () => false, isStringSelectMenu: () => false,
  });
  await require("../events/guild/messageCreate")(client, {
    client, content: "!p musica", author: { id: "2", bot: false }, guild: { id: "10" }, channel: { id: "20" },
    member: { id: "2", permissions: { has: () => true }, roles: { cache: new Collection() } }, reply: async () => ({ delete: async () => {} }),
  });

  assert.deepEqual(ran, ["slash", "prefix"]);
  assert.deepEqual(events.map(({ name, source, userId }) => [name, source, userId]), [["play", "slash", "1"], ["play", "prefix", "2"]]);
  assert.deepEqual(totals, [{ commandsUsed: 1, "topCommands.play": 1 }, { commandsUsed: 1, "topCommands.play": 1 }]);
});

test("as estatísticas separam a equipe das outras pessoas e somam cassino e jogos", async (t) => {
  t.mock.method(UsageEvent, "aggregate", async ([{ $match }]) => ($match.type === "command"
    ? [{ _id: "help", count: 2, devCount: 2, users: ["dev"] }, { _id: "play", count: 5, devCount: 1, users: ["dev", "a", "b"] }]
    : [{ _id: "ppt", count: 1, devCount: 0, users: ["a"] }]));
  t.mock.method(CasinoHistory, "aggregate", async () => [{ _id: "slots", count: 4, devCount: 1, users: ["dev", "a"] }]);
  t.mock.method(UsageEvent, "distinct", async () => ["10", "11"]);
  t.mock.method(UsageEvent, "countDocuments", async (filter) => (filter.source ? 6 : 3));
  t.mock.method(UsageEvent, "findOne", () => ({ sort: () => ({ lean: async () => null }) }));

  const { commands, games, trackedSince } = await getUsageStats({ devIds: ["dev"] });
  assert.equal(trackedSince, null);
  assert.deepEqual(commands, {
    total: 7, devs: 3, slash: 6, others: 2, guilds: 2, lastHour: 3,
    top: [{ name: "play", others: 4, devs: 1 }, { name: "help", others: 0, devs: 2 }],
  });
  assert.deepEqual(games, { total: 5, devs: 1, others: 1, top: [{ name: "slots", others: 3, devs: 1 }, { name: "ppt", others: 1, devs: 0 }] });
});

test("o uso por hora preenche as horas vazias e guarda o registro mais novo na última", async (t) => {
  const { getHourlyUsage } = require("../dashboard/usageStats");
  let pipeline;
  t.mock.method(UsageEvent, "aggregate", async (stages) => { pipeline = stages; return [{ _id: 0, count: 2 }, { _id: 23, count: 3 }, { _id: 24, count: 1 }]; });
  const hours = await getHourlyUsage({ guildId: "g" });
  assert.equal(hours.length, 24);
  assert.deepEqual([hours[0], hours[1], hours[23]], [2, 0, 4]);
  assert.equal(pipeline[0].$match.guildId, "g");
});
