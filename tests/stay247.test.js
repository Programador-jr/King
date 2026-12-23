const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { test } = require("node:test");
require("../handlers/discordCompat");
const attachLavalinkEvents = require("../handlers/lavalinkEvents");
const onVoiceState = require("../events/guild/voiceStateUpdate");
const { setStay247 } = require("../handlers/stay247");

function setup({ stay = false, listeners = 0, playing = false } = {}) {
  const calls = { stop: 0, disconnect: 0, sent: [] };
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
    channels: { cache: new Map([["texto", { send: async (payload) => { calls.sent.push(payload); return {}; } }]]) },
    settings: { get: (_id, key) => values[key], set: (_id, value, key) => { values[key] = value; } },
    distube: { getQueue: () => ({ stop: lavalink.stop }) },
  };
  return { calls, client, player, values, voice };
}

const emitFinish = async ({ client, player }) => {
  attachLavalinkEvents(client);
  client.lavalink.emit("finish", player);
  await new Promise((resolve) => setImmediate(resolve));
};

test("fila encerrada: sai do canal, e com 24/7 fica", async () => {
  const off = setup();
  await emitFinish(off);
  assert.equal(off.calls.stop, 1);
  const on = setup({ stay: true });
  await emitFinish(on);
  assert.equal(on.calls.stop, 0);
  assert.equal(on.calls.sent.length, 1);
});

test("fila encerrada sai do canal mesmo sem canal de texto", async () => {
  const context = setup();
  context.client.channels.cache.clear();
  await emitFinish(context);
  assert.equal(context.calls.stop, 1);
});

test("canal vazio: sai, e com 24/7 fica", async () => {
  for (const [stay, expected] of [[false, 1], [true, 0]]) {
    const { calls, client, voice } = setup({ stay });
    await onVoiceState(client, { channelId: "voz", channel: voice }, { channelId: null });
    assert.equal(calls.disconnect, expected);
  }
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
