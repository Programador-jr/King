require("../handlers/discordCompat");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { readdirSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { ChannelType, Collection, PermissionsBitField } = require("discord.js");
const loadSlashCommands = require("../handlers/slashCommands");
const TicketHandler = require("../handlers/tickets");
const { createSettingsStore } = require("./helpers/settingsStore");

const GUILD_ID = "123456789012345678";
const GROUPS = { Configurações: "configuracoes", Diversão: "diversao", Info: "info", Jogos: "jogos", Ticket: "ticket" };
const prefixCommands = (folder) => readdirSync(path.join(__dirname, "../commands", folder))
  .map((file) => require(path.join(__dirname, "../commands", folder, file)));

/** Mesma ordem do armazenamento real: set(servidor, valor, chave). */
function createSettings() {
  const store = createSettingsStore();
  return { ...store, set: (id, value, key) => (key === undefined ? store.set(id, value) : store.set(id, key, value)) };
}

function createClient() {
  const client = Object.assign(new EventEmitter(), {
    slashCommands: new Collection(), commands: new Collection(), aliases: new Collection(), categories: [],
    settings: createSettings(), allEmojis: { x: "x", check_mark: "ok" },
    user: { id: "bot", username: "King", displayAvatarURL: () => "https://example.com/a.png" }, ws: { ping: 1 }, uptime: 1000,
  });
  client.guilds = { cache: new Collection([[GUILD_ID, {
    name: "Reino", id: GUILD_ID,
    commands: { set: async (list) => { client.published = list; return new Collection(); } },
  }]]) };
  for (const folder of Object.keys(GROUPS)) prefixCommands(folder).forEach((command) => client.commands.set(command.name, command));
  loadSlashCommands(client);
  return client;
}

let messageCount = 0;
class FakeChannel {
  constructor(name = "geral") { this.id = "canal"; this.name = name; this.sent = []; }
  async send(payload) { this.sent.push(payload); return { id: `mensagem-${++messageCount}` }; }
  async sendTyping() { return this.id; }
}

function createInteraction({ options = {}, permissions = 0n, channel = new FakeChannel() } = {}) {
  const user = { id: "pessoa", tag: "pessoa", username: "pessoa", avatarURL: () => null, displayAvatarURL: () => "https://example.com/a.png" };
  const get = (name) => options[name] ?? null;
  const sent = [];
  const answer = (kind) => async (payload) => {
    // O Discord recusa uma segunda resposta e um followUp antes da primeira.
    assert.equal(kind === "followUp", interaction.deferred || interaction.replied, kind);
    interaction.replied = true;
    sent.push(payload);
    return { edit: async (next) => sent.push(next), createMessageComponentCollector: () => new EventEmitter() };
  };
  const interaction = {
    id: "interacao", guildId: GUILD_ID, channelId: channel.id, channel, user, sent, deferred: false, replied: false,
    createdTimestamp: Date.now(),
    guild: { id: GUILD_ID, channels: { cache: new Collection() }, roles: { cache: new Collection() }, members: { cache: new Collection() } },
    member: { id: user.id, permissions: new PermissionsBitField(permissions) },
    options: { getString: get, getInteger: get, getUser: get, getMember: get, getRole: get, getChannel: get },
    deferReply: async () => { interaction.deferred = true; },
    reply: answer("reply"), followUp: answer("followUp"),
  };
  interaction.member.guild = interaction.guild;
  return interaction;
}

const client = createClient();
const run = (key, interaction) => client.slashCommands.get(key).runSlash(client, interaction);
const text = (interaction) => JSON.stringify(interaction.sent);
const ManageGuild = PermissionsBitField.Flags.ManageGuild;

test("todo comando das categorias migradas existe também como slash", () => {
  for (const [folder, group] of Object.entries(GROUPS)) {
    for (const { name } of prefixCommands(folder)) assert.ok(client.slashCommands.has(group + name), `/${group} ${name}`);
  }
});

test("a lista publicada respeita as regras do Discord", async () => {
  client.emit("clientReady");
  await new Promise(setImmediate);
  assert.ok(client.published.length <= 100);
  for (const group of Object.values(GROUPS)) assert.ok(client.published.some(({ name }) => name === group), group);
  for (const command of client.published) {
    assert.ok(command.options.length <= 25, command.name);
    for (const { name, options = [] } of command.options) {
      const required = options.map((option) => Boolean(option.required));
      assert.deepEqual(required, [...required].sort((a, b) => b - a), `${command.name} ${name}: obrigatórias primeiro`);
    }
  }
});

test("sem a permissão exigida, o slash não altera nada", async () => {
  for (const [folder, group] of Object.entries(GROUPS)) {
    for (const command of prefixCommands(folder).filter(({ memberpermissions }) => memberpermissions?.length)) {
      const interaction = createInteraction({ options: { prefixo: "?", volume: 10, acao: "panel" } });
      await run(group + command.name, interaction);
      assert.match(text(interaction), /não tem permissão/, command.name);
      assert.equal(interaction.channel.sent.length, 0, command.name);
    }
  }
  assert.notEqual(client.settings.get(GUILD_ID, "prefix"), "?");
});

test("com a permissão, prefixo e volume são salvos", async () => {
  await run("configuracoesprefix", createInteraction({ permissions: ManageGuild, options: { prefixo: " ? " } }));
  await run("configuracoesdefaultvolume", createInteraction({ permissions: ManageGuild, options: { volume: 80 } }));
  assert.equal(client.settings.get(GUILD_ID, "prefix"), "?");
  assert.equal(client.settings.get(GUILD_ID, "defaultvolume"), 80);
});

test("comandos simples respondem à interação", async () => {
  const ana = { id: "1", username: "Ana" };
  const bia = { id: "2", username: "Bia" };
  const cases = [
    ["diversao8ball", { pergunta: "Vai chover?" }, /Vai chover\?/],
    ["diversaoship", { usuario1: ana, usuario2: bia }, /Ana \+ Bia/],
    ["jogoscaraoucoroa", { palpite: "cara" }, /Seu palpite/],
    ["jogosppt", { jogada: "pedra" }, /Sua jogada/],
    ["jogosppt", {}, /ppt_pedra/],
    ["jogosjogodavelha", { adversario: bia }, /Modo 2P/],
    ["infohelp", { busca: "ping" }, /lat/],
    ["infohelp", {}, /help_category_select/],
    ["infoping", {}, /Pong/],
    ["infoinvite", {}, /oauth2/],
    ["infosource", {}, /github/],
    ["infouptime", {}, /online/],
    ["infocommandcount", {}, /Categorias/],
  ];
  for (const [key, options, expected] of cases) {
    const interaction = createInteraction({ options });
    await run(key, interaction);
    await new Promise(setImmediate);
    assert.match(text(interaction), expected, key);
  }
});

test("o canal do slash mantém os métodos do canal real", async () => {
  let channel;
  client.commands.set("espiao", { name: "espiao", run: async (_client, message) => { channel = message.channel; } });
  const { runSlashCommand } = require("../handlers/slashCommandUtils");
  await runSlashCommand(client, createInteraction(), "espiao");
  assert.equal(await channel.sendTyping(), "canal");
  assert.equal(channel.name, "geral");
});

test("o painel criado por comando é uma mensagem do canal com botão reconhecido", async () => {
  client.ticketHandler = new TicketHandler(client);
  const publish = async (key, options) => {
    const interaction = createInteraction({ permissions: ManageGuild, options });
    await run(key, interaction);
    assert.equal(interaction.channel.sent.length, 1);
    assert.equal(interaction.sent[0].flags, 64);
    return interaction.channel.sent[0].components[0].toJSON().components[0].custom_id;
  };
  const category = { id: "categoria", name: "Suporte", type: ChannelType.GuildCategory };
  const settingsRun = createInteraction({ permissions: ManageGuild, options: { acao: "category", categoria: category } });
  settingsRun.guild.channels.cache.set(category.id, category);
  await run("ticketticketsettings", settingsRun);
  assert.equal(client.settings.get(GUILD_ID, "ticketCategory"), "categoria");

  const first = await publish("ticketpainelticket");
  const panel = client.ticketHandler.findPanelByButtonId(GUILD_ID, first);
  assert.equal(panel.categoryId, "categoria");
  assert.equal(panel.useCategory, true);

  await new Promise((resolve) => setTimeout(resolve, 5));
  const second = await publish("ticketticketsettings", { acao: "panel" });
  assert.ok(client.ticketHandler.findPanelByButtonId(GUILD_ID, second));
  assert.equal(client.ticketHandler.findPanelByButtonId(GUILD_ID, first), null);
});

test("fechar pelo slash avisa no canal e responde só para quem fechou", async () => {
  client.ticketHandler = {
    getTicket: () => ({ ticketNumber: 7, userId: "pessoa", status: "open" }),
    closeTicket: async () => ({ ticketNumber: 7 }),
    sendCloseLog: async () => {},
  };
  const interaction = createInteraction({ permissions: ManageGuild, channel: new FakeChannel("ticket-7") });
  await run("ticketclose", interaction);
  assert.equal(interaction.channel.sent.length, 2);
  assert.deepEqual(interaction.sent, [{ content: "Ticket fechado.", flags: 64 }]);
});
