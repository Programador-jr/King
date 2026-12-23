const assert = require("node:assert/strict");
const { beforeEach, test } = require("node:test");
require("../handlers/discordCompat");
const Warnings = require("../databases/warnings");
const store = require("../handlers/caseStore");
const { handleAppealInteraction } = require("../handlers/appeals");
const { parseCaseNumber } = require("../handlers/caseView");
const { punish } = require("../handlers/punishments");
const TicketHandler = require("../handlers/tickets");
const { createSettingsStore } = require("./helpers/settingsStore");

const GUILD_ID = "123456789012345678";
let cases;
let env;

// Banco em memória com as mesmas regras do caseStore.
Object.assign(store, {
  createCase: async (guildId, data) => {
    const record = { ...data, guildId, number: cases.size + 1, revokedAt: null, createdAt: new Date() };
    cases.set(record.number, record);
    return record;
  },
  deleteCase: async (_guildId, number) => cases.delete(number),
  getCase: async (_guildId, number) => cases.get(number) || null,
  revokeCases: async (_guildId, { number }, tag) => Object.assign(cases.get(number), { revokedAt: new Date(), revokedByTag: tag }),
  hasNewerActiveCase: async ({ number, type, userId }) => [...cases.values()]
    .some((item) => item.number > number && item.type === type && item.userId === userId && !item.revokedAt),
  claimAppeal: async (_guildId, number, userId, text) => {
    const record = cases.get(number);
    if (!record || record.userId !== userId || record.appeal || record.revokedAt) return null;
    record.appeal = { status: "pending", text };
    return record;
  },
  releaseAppeal: async (_guildId, number) => { delete cases.get(number).appeal; },
  setAppealTicket: async (_guildId, number, ticket) => { cases.get(number).appeal.ticketNumber = ticket; },
  moveAppeal: async (_guildId, number, from, to) => {
    const record = cases.get(number);
    if (record?.appeal?.status !== from) return null;
    record.appeal.status = to;
    return record;
  },
});

beforeEach(() => {
  cases = new Map();
  const calls = [];
  const dms = [];
  const sent = [];
  const createUser = (id) => ({
    id, tag: id,
    send: async (payload) => {
      dms.push(payload);
      return { delete: async () => dms.splice(dms.indexOf(payload), 1) };
    },
  });
  const settings = createSettingsStore();
  const everyone = { id: GUILD_ID };
  const guild = {
    id: GUILD_ID, name: "Reino",
    roles: { everyone, cache: new Map([["mod", {}]]) },
    members: { fetch: async () => { throw new Error("Unknown Member"); } },
    bans: { remove: async (id) => { calls.push(["unban", id]); } },
    channels: {
      cache: new Map(),
      create: async (options) => {
        calls.push(["channel", options.permissionOverwrites.map(({ id }) => id)]);
        return { id: "canal", send: async (payload) => sent.push(payload) };
      },
    },
  };
  const client = {
    settings, user: { id: "bot" }, allEmojis: {},
    guilds: { cache: new Map([[GUILD_ID, guild]]) },
    users: { fetch: async (id) => createUser(id) },
  };
  client.ticketHandler = new TicketHandler(client);
  settings.set(GUILD_ID, "appealsEnabled", true);
  settings.set(GUILD_ID, "moderationRoles", ["mod", "cargo-apagado"]);
  env = { calls, client, createUser, dms, guild, sent, settings };
});

const ban = (execute = async () => {}) => punish({
  client: env.client,
  message: { guild: env.guild, author: env.createUser("moderador") },
  type: "ban", user: env.createUser("alvo"), reason: "spam", execute,
});

function interact(customId, userId, { modal = false, roles = [] } = {}) {
  const replies = [];
  const interaction = {
    customId, replies, user: env.createUser(userId), guild: env.guild,
    member: {
      guild: env.guild, permissions: { has: () => false },
      roles: { cache: { some: (check) => roles.map((id) => ({ id })).some(check) } },
    },
    message: { edit: async () => {} },
    fields: { getTextInputValue: () => "foi engano, peço revisão" },
    isButton: () => !modal, isModalSubmit: () => modal,
    reply: async ({ content }) => { interaction.replied = true; replies.push(content); },
    deferReply: async () => { interaction.deferred = true; },
    editReply: async (content) => replies.push(content),
    showModal: async (form) => replies.push(form.data.custom_id),
  };
  return handleAppealInteraction(env.client, interaction).then((handled) => ({ handled, reply: replies.at(-1) }));
}
const appeal = (userId = "alvo") => interact(`appeal-modal:${GUILD_ID}:1`, userId, { modal: true });
const decide = (action, userId = "moderador", roles = ["mod"]) => interact(`appeal-${action}:${GUILD_ID}:1`, userId, { roles });

test("a punição gera um caso e avisa com o botão de apelar", async () => {
  assert.equal((await ban()).caseNumber, 1);
  assert.equal(cases.get(1).userId, "alvo");
  assert.equal(env.dms[0].components[0].components[0].data.custom_id, `appeal:${GUILD_ID}:1`);
  env.settings.set(GUILD_ID, "appealsEnabled", false);
  await ban();
  assert.equal(env.dms.length, 1, "com apelações desligadas, banimento continua sem DM");
});

test("se a punição falhar, o caso e o aviso são desfeitos", async () => {
  await assert.rejects(ban(async () => { throw new Error("Missing Permissions"); }), /Missing Permissions/);
  assert.equal(cases.size, 0);
  assert.equal(env.dms.length, 0);
});

test("a apelação abre um ticket para a moderação e só vale uma vez", async () => {
  await ban();
  assert.equal((await interact(`appeal:${GUILD_ID}:1`, "alvo")).reply, `appeal-modal:${GUILD_ID}:1`);
  assert.match((await appeal("outra-pessoa")).reply, /entre os seus/);
  assert.match((await appeal()).reply, /decisão chega por aqui/);
  // Quem foi banido não entra nas permissões do canal, nem um cargo que não existe mais.
  assert.deepEqual(env.calls, [["channel", [GUILD_ID, "bot", "mod"].map((id) => (id === GUILD_ID ? env.guild.roles.everyone : id))]]);
  assert.equal(env.client.ticketHandler.getTicket(GUILD_ID, 1).caseNumber, 1);
  assert.equal(cases.get(1).appeal.ticketNumber, 1);
  assert.match((await appeal()).reply, /já foi apelado/);
});

test("quem já tem ticket aberto pode apelar depois de encerrá-lo", async () => {
  await ban();
  const other = await env.client.ticketHandler.createTicket(GUILD_ID, "alvo", "dúvida");
  await env.client.ticketHandler.createTicketChannel(env.guild, other, null);
  assert.match((await appeal()).reply, /ticket aberto/);
  assert.equal(cases.get(1).appeal, undefined);
});

test("só a moderação decide, uma vez, e aceitar desfaz o banimento", async () => {
  await ban();
  await appeal();
  env.calls.length = 0;
  assert.match((await decide("accept", "curioso", [])).reply, /Só a moderação/);
  assert.match((await decide("accept", "alvo")).reply, /sua própria/);
  assert.match((await decide("accept")).reply, /aceita/);
  assert.deepEqual(env.calls, [["unban", "alvo"]]);
  assert.ok(cases.get(1).revokedAt);
  assert.match((await decide("deny")).reply, /já foi decidida/);
});

test("aceitar um caso antigo não derruba um banimento mais novo", async () => {
  await ban();
  await appeal();
  await ban();
  env.calls.length = 0;
  await decide("accept");
  assert.deepEqual(env.calls, []);
  assert.equal(cases.get(2).revokedAt, null);
});

test("se não der para desfazer a punição, a apelação volta a ficar pendente", async (t) => {
  t.mock.method(console, "error", () => {});
  await ban();
  await appeal();
  env.guild.bans.remove = async () => { throw new Error("Missing Permissions"); };
  assert.match((await decide("accept")).reply, /Não consegui desfazer/);
  assert.equal(cases.get(1).appeal.status, "pending");
  assert.equal(cases.get(1).revokedAt, null);
});

test("aceitar um aviso remove só o aviso daquele caso", async (t) => {
  const update = t.mock.method(Warnings, "updateOne", async () => {});
  await punish({ client: env.client, message: { guild: env.guild, author: env.createUser("moderador") }, type: "warn", user: env.createUser("alvo"), reason: "flood", execute: async () => {} });
  await appeal();
  await decide("accept");
  assert.deepEqual(update.mock.calls[0].arguments[1], { $pull: { warnings: { caseNumber: 1 } } });
});

test("outros botões seguem o caminho normal e o número aceita #", async () => {
  assert.equal((await interact("close_ticket", "alvo")).handled, false);
  assert.equal(parseCaseNumber("#12"), 12);
  for (const invalid of ["", "0", "abc", "1.5", undefined]) assert.equal(parseCaseNumber(invalid), null);
});
