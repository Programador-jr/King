const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { test } = require("node:test");
require("../handlers/discordCompat");
const attachLavalinkEvents = require("../handlers/lavalinkEvents");
const onVoiceState = require("../events/guild/voiceStateUpdate");
const { LEAVE_AFTER_MS, cancelLeave } = require("../handlers/leaveCountdown");
const { setStay247 } = require("../handlers/stay247");

function setup({ stay = false, listeners = 0, playing = false } = {}) {
  const calls = { stop: 0, disconnect: 0, deleted: 0, sent: [], edited: [] };
  const values = { stay247: stay };
  const members = new Map(Array.from({ length: listeners }, (_, i) => [`u${i}`, { id: `u${i}`, user: { bot: false } }]));
  const voice = { id: "voz", members: { filter: (fn) => new Map([...members].filter(([, m]) => fn(m))), values: () => members.values() } };
  const guild = { id: "g", channels: { cache: new Map([["voz", voice]]) } };
  guild.me = { voice: { channel: voice, disconnect: async () => { calls.disconnect += 1; } } };
  voice.guild = guild;
  const player = { guildId: "g", voiceChannelId: "voz", textChannelId: "texto", queue: { current: playing ? {} : null } };
  const lavalink = Object.assign(new EventEmitter(), { getPlayer: () => player, stop: async () => { calls.stop += 1; } });
  const client = {
    user: { id: "bot" }, lavalink,
    guilds: { cache: new Map([["g", guild]]) },
    channels: { cache: new Map([["texto", { send: async (payload) => { calls.sent.push(payload); return { edit: async (next) => calls.edited.push(next), delete: async () => { calls.deleted += 1; } }; } }]]) },
    settings: { get: (_id, key) => values[key], set: (_id, value, key) => { values[key] = value; } },
    distube: { getQueue: () => ({ stop: lavalink.stop }) },
  };
  return { calls, client, members, player, values, voice };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));
const emitFinish = async ({ client, player }) => {
  attachLavalinkEvents(client);
  client.lavalink.emit("finish", player);
  await settle();
};
const leaveVoice = ({ client, voice }) => onVoiceState(client, { channelId: "voz", channel: voice }, { id: "u0", channelId: null, guild: voice.guild });
const useClock = async (t) => {
  await cancelLeave("g");
  t.mock.timers.enable({ apis: ["setTimeout"] });
};

test("fila encerrada: avisa com contagem, sai só no fim e atualiza o aviso", async (t) => {
  await useClock(t);
  const { calls, ...context } = setup({ listeners: 1 });
  await emitFinish(context);
  assert.match(calls.sent[0].embeds[0].data.description, /Vou sair do canal <t:\d+:R>/);
  t.mock.timers.tick(LEAVE_AFTER_MS - 1);
  await settle();
  assert.equal(calls.stop, 0);
  t.mock.timers.tick(1);
  await settle();
  assert.equal(calls.stop, 1);
  assert.equal(calls.edited[0].embeds[0].data.title, "Saí do canal");
});

test("com 24/7 não há contagem, e ligar durante a contagem cancela", async (t) => {
  await useClock(t);
  const on = setup({ stay: true });
  await emitFinish(on);
  t.mock.timers.tick(LEAVE_AFTER_MS);
  await settle();
  assert.equal(on.calls.stop, 0);
  assert.equal(on.calls.sent.length, 1);

  const late = setup();
  await emitFinish(late);
  await setStay247(late.client, "g", true);
  await settle();
  t.mock.timers.tick(LEAVE_AFTER_MS);
  await settle();
  assert.equal(late.calls.deleted, 1);
  assert.equal(late.calls.stop, 0);
});

test("música nova cancela a contagem, e um pedido em andamento a segura", async (t) => {
  await useClock(t);
  const context = setup({ listeners: 1 });
  context.client.lavalink.pendingPlays = new Map([["g", 1]]);
  await emitFinish(context);
  t.mock.timers.tick(LEAVE_AFTER_MS);
  await settle();
  assert.equal(context.calls.stop, 0);
  context.player.queue.current = {};
  context.client.lavalink.pendingPlays.clear();
  t.mock.timers.tick(5000);
  await settle();
  assert.equal(context.calls.stop, 0);
  assert.equal(context.calls.deleted, 1);
});

test("fila encerrada sai do canal mesmo sem canal de texto", async (t) => {
  await useClock(t);
  const context = setup();
  context.client.channels.cache.clear();
  await emitFinish(context);
  t.mock.timers.tick(LEAVE_AFTER_MS);
  await settle();
  assert.equal(context.calls.stop, 1);
});

test("canal vazio: conta uma vez só, e fica se alguém voltar", async (t) => {
  await useClock(t);
  const gone = setup({ playing: true });
  await leaveVoice(gone);
  await leaveVoice(gone);
  assert.equal(gone.calls.sent.length, 1);
  t.mock.timers.tick(LEAVE_AFTER_MS);
  await settle();
  assert.equal(gone.calls.stop, 1);

  const back = setup({ playing: true });
  await leaveVoice(back);
  back.members.set("u1", { id: "u1", user: { bot: false } });
  await onVoiceState(back.client, { channelId: null }, { id: "u1", channelId: "voz", guild: back.voice.guild });
  t.mock.timers.tick(LEAVE_AFTER_MS);
  await settle();
  assert.equal(back.calls.stop, 0);
  assert.equal(back.calls.deleted, 1);

  const stay = setup({ stay: true, playing: true });
  await leaveVoice(stay);
  assert.equal(stay.calls.sent.length, 0);
});

test("desligar o 24/7 só tira o bot do canal se ele estiver parado ou sozinho", async () => {
  const idle = setup({ stay: true, listeners: 1 });
  assert.deepEqual(await setStay247(idle.client, "g", false), { left: true });
  const alone = setup({ stay: true, playing: true });
  assert.deepEqual(await setStay247(alone.client, "g", false), { left: true });
  const busy = setup({ stay: true, playing: true, listeners: 1 });
  assert.deepEqual(await setStay247(busy.client, "g", false), { left: false });
  assert.equal(busy.values.stay247, false);
});

test("salvar com o 24/7 já desligado não interrompe nada", async () => {
  const { calls, client } = setup({ stay: false });
  await setStay247(client, "g", false);
  assert.equal(calls.stop, 0);
});
