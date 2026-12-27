require("../handlers/discordCompat");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { test } = require("node:test");
const { ChannelType, Collection, PermissionFlagsBits, PermissionsBitField } = require("discord.js");
const BotBan = require("../databases/botBan");
const GuildAudit = require("../databases/guildAudit");
const GuildStats = require("../databases/infos");
const UsageEvent = require("../databases/usageEvent");
const interactionCreate = require("../events/guild/interactionCreate");
const loadSlashCommands = require("../handlers/slashCommands");
const { findWelcomeChannel } = require("../handlers/quickStart");

const SHORTCUTS = ["play", "skip", "stop", "fila", "adivinhe", "daily", "missoes", "perfil", "ranking", "loja", "votar", "help"];
const { ViewChannel, SendMessages, EmbedLinks } = PermissionFlagsBits;

function createClient(settings = {}) {
  const ran = [];
  const command = (name) => [name, { name, run: async (_client, message, args) => { ran.push([name, args, message.author.id]); } }];
  const client = Object.assign(new EventEmitter(), {
    ran, user: { id: "999" }, config: { prefix: "!" }, allEmojis: { x: "x" },
    slashCommands: new Collection(), aliases: new Collection(),
    commands: new Collection(["play", "daily", "help", "list"].map(command)),
    settings: { ensure() {}, get: (_id, key) => settings[key] },
    application: { commands: {} },
  });
  client.guilds = { cache: new Collection([["10", { name: "Reino", id: "10", commands: { set: async (list) => { client.published = list; return new Collection(); } } }]]) };
  loadSlashCommands(client);
  client.emit("clientReady");
  return client;
}

function createInteraction({ kind, ...extra }) {
  const replies = [];
  return {
    id: "1", user: { id: "2" }, guildId: "10", channelId: "20", channel: {}, customId: "", replies,
    member: { id: "2", permissions: new PermissionsBitField() },
    options: { getSubcommand: () => { throw new Error("sem subcomando"); }, getString: () => "musica" },
    isModalSubmit: () => kind === "modal", isButton: () => kind === "button", isStringSelectMenu: () => false,
    reply: async (payload) => { replies.push(payload); },
    ...extra,
  };
}

function mockDatabase(t) {
  const events = [];
  t.mock.method(UsageEvent, "create", async (event) => { events.push(event); });
  t.mock.method(GuildStats, "findByIdAndUpdate", async () => {});
  t.mock.method(BotBan, "findOne", () => ({ lean: async () => null, then: (done) => done(null) }));
  return events;
}

test("os atalhos são publicados com as opções do comando completo, sem nomes repetidos", () => {
  const { published } = createClient();
  const names = published.map(({ name }) => name);
  assert.equal(new Set(names).size, names.length);
  for (const name of SHORTCUTS) assert.ok(names.includes(name), name);
  assert.deepEqual(published.find(({ name }) => name === "play").options.map(({ name, required }) => [name, required]), [["busca", true]]);
});

test("/play roda o mesmo comando e respeita os canais de música", async (t) => {
  const events = mockDatabase(t);
  const client = createClient();
  await interactionCreate(client, createInteraction({ commandName: "play" }));
  await interactionCreate(client, createInteraction({ commandName: "fila" }));
  assert.deepEqual(client.ran.map(([name]) => name), ["play", "list"]);
  assert.deepEqual(events.map(({ name, source }) => [name, source]), [["play", "slash"], ["list", "slash"]]);

  const restricted = createClient({ musicChannels: ["outro"] });
  const blocked = createInteraction({ commandName: "play" });
  await interactionCreate(restricted, blocked);
  assert.equal(restricted.ran.length, 0);
  assert.equal(blocked.replies.length, 1);
});

test("os botões da chegada abrem a busca e executam os comandos", async (t) => {
  const events = mockDatabase(t);
  const client = createClient();
  const modals = [];
  await interactionCreate(client, createInteraction({ kind: "button", customId: "king-start:play", showModal: async (modal) => { modals.push(modal.toJSON()); } }));
  assert.equal(modals.length, 1);
  assert.equal(client.ran.length, 0);

  await interactionCreate(client, createInteraction({ kind: "modal", customId: modals[0].custom_id, fields: { getTextInputValue: () => "noite no castelo" } }));
  await interactionCreate(client, createInteraction({ kind: "button", customId: "king-start:daily" }));
  await interactionCreate(client, createInteraction({ kind: "button", customId: "king-start:help" }));
  assert.deepEqual(client.ran, [["play", ["noite no castelo"], "2"], ["daily", [], "2"], ["help", [], "2"]]);
  assert.deepEqual(events.map(({ source }) => source), ["button", "button", "button"]);
});

const channel = (name, rawPosition, everyone, bot = [ViewChannel, SendMessages, EmbedLinks]) => ({
  name, rawPosition, type: ChannelType.GuildText, sent: [],
  permissionsFor: (target) => new PermissionsBitField(target === "everyone" ? everyone : bot),
  async send(payload) { this.sent.push(payload); },
});
const createGuild = (channels, systemChannel = null) => ({
  id: "10", name: "Reino", ownerId: "5", memberCount: 3, systemChannel, iconURL: () => null,
  members: { me: "bot" }, roles: { everyone: "everyone" }, channels: { cache: new Collection(channels.map((item) => [item.name, item])) },
});

test("a mensagem de chegada evita canais fechados e de avisos", () => {
  const rules = channel("regras", 0, [ViewChannel]);
  const staff = channel("equipe", 1, []);
  const muted = channel("sem-embed", 2, [ViewChannel, SendMessages], [ViewChannel]);
  const chat = channel("geral", 3, [ViewChannel, SendMessages]);
  const later = channel("off", 4, [ViewChannel, SendMessages]);
  assert.equal(findWelcomeChannel(createGuild([later, rules, staff, muted, chat], rules)), chat);
  assert.equal(findWelcomeChannel(createGuild([chat, later], later)), later);
  assert.equal(findWelcomeChannel(createGuild([rules, staff])), null);
});

test("ao entrar, o King se apresenta no canal e os botões do dono não mostram o código do emoji", async (t) => {
  mockDatabase(t);
  t.mock.method(GuildAudit, "create", async () => {});
  t.mock.method(console, "log", () => {});
  const chat = channel("geral", 0, [ViewChannel, SendMessages]);
  const direct = [];
  const guild = { ...createGuild([chat]), fetchOwner: async () => ({ user: { id: "5", tag: "dono", send: async (payload) => { direct.push(payload); } } }) };
  await require("../events/guild/guildCreate")({ channels: { cache: new Collection() } }, guild);

  const rows = [chat.sent[0], direct[0]].map(({ components }) => components[0].toJSON().components);
  assert.deepEqual(rows[0].slice(0, 3).map((button) => button.custom_id), ["king-start:play", "king-start:daily", "king-start:help"]);
  for (const button of rows.flat()) {
    assert.doesNotMatch(button.label, /[<>:]/);
    assert.match(button.emoji.id, /^\d+$/);
  }
});
