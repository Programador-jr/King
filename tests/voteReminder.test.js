const assert = require("node:assert/strict");
const { test } = require("node:test");
const VoteReminder = require("../databases/voteReminder");
const VoteReward = require("../databases/voteReward");
const { REMIND_OFF, REMIND_ON, createVoteButtons, handleVoteReminderInteraction, scheduleReminder, sendDueReminders } = require("../handlers/voteReminder");

const HOUR = 60 * 60 * 1000;

/** Banco em memória com só o que o lembrete usa. */
function setup(t, { votedHoursAgo = null, reminders = {}, sendError } = {}) {
  const store = new Map(Object.entries(reminders));
  const sent = [];
  t.mock.method(console, "error", () => {});
  t.mock.method(VoteReward, "findOne", () => ({ sort: async () => (votedHoursAgo === null ? null : { votedAt: new Date(Date.now() - votedHoursAgo * HOUR) }) }));
  t.mock.method(VoteReminder, "exists", async ({ userId }) => (store.has(userId) ? { _id: 1 } : null));
  t.mock.method(VoteReminder, "deleteOne", async ({ userId }) => store.delete(userId));
  t.mock.method(VoteReminder, "updateOne", async ({ userId }, { $set }, { upsert } = {}) => { if (upsert || store.has(userId)) store.set(userId, $set.remindAt); });
  t.mock.method(VoteReminder, "findOneAndUpdate", async ({ remindAt }) => {
    const due = [...store].find(([, date]) => date && date <= remindAt.$lte);
    if (!due) return null;
    store.set(due[0], null);
    return { userId: due[0] };
  });
  const client = { user: { id: "999" }, users: { fetch: async (id) => ({ send: async (payload) => { if (sendError) throw sendError; sent.push([id, payload]); } }) } };
  return { client, sent, store };
}
const labels = (rows) => rows.flatMap((row) => row.toJSON().components.map(({ label }) => label));
const click = async (client, customId) => {
  const replies = [];
  const handled = await handleVoteReminderInteraction(client, { customId, user: { id: "2" }, isButton: () => true, deferReply: async () => {}, editReply: async (payload) => { replies.push(payload); } });
  return { handled, reply: replies[0] };
};

test("votar só aparece quando já pode, e o lembrete some depois de ligado", async (t) => {
  const free = setup(t);
  assert.deepEqual(labels(await createVoteButtons(free.client, "2")), ["Votar e ganhar 500", "Me lembrar de votar"]);
  const waiting = setup(t, { votedHoursAgo: 3 });
  assert.deepEqual(labels(await createVoteButtons(waiting.client, "2")), ["Me lembrar de votar"]);
  const on = setup(t, { votedHoursAgo: 3, reminders: { 2: null } });
  assert.deepEqual(await createVoteButtons(on.client, "2"), []);
  assert.deepEqual(labels(await createVoteButtons(on.client, "2", { manage: true })), ["Votar e ganhar 500", "Parar lembretes"]);
});

test("se o banco falhar, o /daily ainda mostra o link", async (t) => {
  const { client } = setup(t);
  t.mock.method(VoteReminder, "exists", async () => { throw new Error("fora do ar"); });
  assert.deepEqual(labels(await createVoteButtons(client, "2")), ["Votar e ganhar 500"]);
});

test("ligar agenda para o próximo voto possível, e desligar apaga o registro", async (t) => {
  const { client, store } = setup(t, { votedHoursAgo: 3 });
  const on = await click(client, REMIND_ON);
  assert.match(on.reply.content, /Aviso você <t:\d+:R>/);
  assert.ok(Math.abs(store.get("2") - (Date.now() + 9 * HOUR)) < 5000);
  await click(client, REMIND_OFF);
  assert.equal(store.size, 0);
  assert.equal((await click(client, "outro")).handled, false);
});

test("o voto agenda só para quem pediu", async (t) => {
  const { store } = setup(t, { reminders: { 2: null } });
  await scheduleReminder("2");
  await scheduleReminder("3");
  assert.ok(store.get("2") > new Date());
  assert.equal(store.has("3"), false);
});

test("avisa uma vez só por voto, e não quem já votou de novo", async (t) => {
  const past = () => new Date(Date.now() - 1000);
  const due = setup(t, { votedHoursAgo: 12.1, reminders: { 2: past(), 3: new Date(Date.now() + HOUR), 4: null } });
  await sendDueReminders(due.client);
  await sendDueReminders(due.client);
  assert.deepEqual(due.sent.map(([id]) => id), ["2"]);
  assert.deepEqual(labels(due.sent[0][1].components), ["Votar e ganhar 500", "Parar lembretes"]);

  const again = setup(t, { votedHoursAgo: 1, reminders: { 2: past() } });
  await sendDueReminders(again.client);
  assert.equal(again.sent.length, 0);
});

test("mensagem privada fechada desliga o lembrete, outra falha não", async (t) => {
  for (const [code, size] of [[50007, 0], [500, 1]]) {
    const { client, store } = setup(t, { votedHoursAgo: 13, reminders: { 2: new Date(0) }, sendError: Object.assign(new Error("falhou"), { code }) });
    await sendDueReminders(client);
    assert.equal(store.size, size);
  }
});
