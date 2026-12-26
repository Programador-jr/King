require("../handlers/discordCompat");
const assert = require("node:assert/strict");
const { existsSync } = require("node:fs");
const { EventEmitter } = require("node:events");
const { test } = require("node:test");
const { MessageFlags } = require("discord.js");
const { createCanvas, loadImage } = require("@napi-rs/canvas");
const GuildStats = require("../databases/infos");
const { ICONS, syncPlayerIcons } = require("../handlers/playerIcons");
const { createFinishedMessage, createPlayerMessage } = require("../handlers/playerMessage");
const { getQuickStartCommand } = require("../handlers/quickStart");
const { createSongDisc } = require("../handlers/songDisc");

const USER = { id: "123456789012345678", username: "miniel" };
const song = (name, extra = {}) => ({ id: name, name, url: `https://youtu.be/${name}`, duration: 200, formattedDuration: "3:20", thumbnail: "https://img.example/a.png", artist: "Banda - Topic", user: USER, ...extra });
const createQueue = (extra = {}) => ({
  id: "10", songs: [song("um"), song("dois"), song("tres"), song("quatro"), song("cinco")], previousSongs: [], paused: false, autoplay: false,
  repeatMode: 0, volume: 60, currentTime: 20, filters: { names: [] }, ...extra,
});
const render = (queue, disc = Buffer.from("x")) => {
  const payload = createPlayerMessage({ queue, endAt: 1800000000, disc, dashboardUrl: "https://painel.example" });
  const parts = payload.components[0].toJSON().components;
  const [header, controls, extras, , next, menu] = parts;
  return { payload, header, controls: controls.components, extras: extras.components, next: next.content, menu: menu.components[0] };
};

test("o painel mostra a música, os controles na ordem do site e as próximas", () => {
  const { payload, header, controls, extras, next, menu } = render(createQueue());
  assert.equal(payload.flags, MessageFlags.IsComponentsV2);
  assert.deepEqual(payload.allowedMentions, { parse: [] });
  assert.equal(payload.files.length, 1);
  assert.equal(header.accessory.media.url, "attachment://disco.png");
  assert.match(header.components[0].content, /### \[um\]\(https:\/\/youtu\.be\/um\)\nBanda$/);
  assert.match(header.components[1].content, /<t:1800000000:R>/);
  assert.deepEqual(controls.map(({ custom_id }) => custom_id), ["5", "previous", "3", "1", "7"]);
  assert.ok(controls.every(({ label }) => !label));
  assert.equal(extras[1].url, "https://painel.example/queue/10");
  assert.match(next, /1\. dois\n2\. tres\n3\. quatro\n-# e mais 1/);
  assert.ok(menu.options.length <= 25);
});

test("o painel desliga o que não dá para usar e mostra o estado atual", () => {
  const { header, controls, next } = render(createQueue({ songs: [song("só [ao vivo] *x*", { isStream: true })], paused: true, repeatMode: 2, autoplay: true }), null);
  assert.equal(header.accessory.media.url, "https://img.example/a.png");
  assert.match(header.components[0].content, /Pausada · autoplay ligado · fila em loop/);
  assert.doesNotMatch(header.components[0].content.split("](")[0].slice(header.components[0].content.indexOf("[") + 1), /[[\]]/);
  assert.match(header.components[1].content, /Ao vivo/);
  assert.deepEqual(controls.map(({ disabled }) => Boolean(disabled)), [true, true, false, true, false]);
  assert.match(next, /Nada na fila/);
});

test("a música encerrada vira uma linha e o botão toca de novo", () => {
  const section = createFinishedMessage(song("um")).components[0].toJSON();
  const customId = section.accessory.custom_id;
  assert.equal(customId, "king-replay:https://youtu.be/um");
  const quick = getQuickStartCommand({ customId, isButton: () => true, isModalSubmit: () => false });
  assert.deepEqual([quick.command.name, quick.group], ["play", "music"]);
  // Um link maior que o limite do Discord fica sem o botão, em vez de derrubar a mensagem.
  assert.equal(createFinishedMessage(song("x", { url: `https://a.example/${"b".repeat(120)}` })).components[0].toJSON().accessory, undefined);
});

test("o disco leva a capa da música no centro e fundo transparente", async (t) => {
  const cover = createCanvas(320, 180);
  const ctx = cover.getContext("2d");
  ctx.fillStyle = "#ff0000";
  ctx.fillRect(0, 0, 320, 180);
  t.mock.method(globalThis, "fetch", async () => new Response(cover.toBuffer("image/png")));
  const image = await loadImage(await createSongDisc("https://img.example/capa.png"));
  const canvas = createCanvas(image.width, image.height);
  const result = canvas.getContext("2d");
  result.drawImage(image, 0, 0);
  assert.deepEqual([...result.getImageData(128, 128, 1, 1).data], [255, 0, 0, 255]);
  assert.equal(result.getImageData(2, 2, 1, 1).data[3], 0);
  assert.equal(await createSongDisc(null), null);
});

test("os ícones novos são enviados uma vez e substituem os antigos", async (t) => {
  t.mock.method(console, "log", () => {});
  const before = { ...ICONS };
  t.after(() => Object.assign(ICONS, before));
  const created = [];
  const emojis = { fetch: async () => new Map([["1", { id: "111111111111111111", name: "player_pause" }]]), create: async ({ name, attachment }) => { created.push(name); assert.ok(existsSync(attachment), attachment); return { id: "222222222222222222", name }; } };
  await syncPlayerIcons({ application: { emojis } });
  assert.equal(created.length, Object.keys(ICONS).length - 1);
  assert.equal(ICONS.pause, "<:player_pause:111111111111111111>");
  assert.equal(render(createQueue()).controls[3].emoji.id, "222222222222222222");
});

test("cada servidor tem o próprio painel, que só é editado quando algo muda", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval", "Date"], now: 1_800_000_000_000 });
  t.mock.method(GuildStats, "findByIdAndUpdate", async () => {});
  const settle = async () => { for (let i = 0; i < 10; i += 1) await new Promise(setImmediate); };
  const queues = { a: createQueue({ id: "a" }), b: createQueue({ id: "b" }) };
  const messages = { a: [], b: [] };
  const createChannel = (id) => ({
    send: async (payload) => {
      const message = { payload, edits: [], collector: Object.assign(new EventEmitter(), { stop() { this.stopped = true; } }), edit: async (next) => { message.edits.push(next); }, createMessageComponentCollector: () => message.collector };
      messages[id].push(message);
      return message;
    },
  });
  const calls = [];
  const lavalink = Object.assign(new EventEmitter(), { getQueue: (id) => queues[id], pause: async (id) => { calls.push(id); queues[id].paused = true; } });
  const guild = (id) => ({ id, me: { voice: { setDeaf: async () => {} } }, members: {} });
  require("../handlers/lavalinkEvents")({
    user: { id: "bot" }, allEmojis: { x: "x" }, lavalink, settings: { get: () => [] },
    guilds: { cache: new Map([["a", guild("a")], ["b", guild("b")]]) }, channels: { cache: new Map([["a", createChannel("a")], ["b", createChannel("b")]]) },
  });
  const player = (id) => ({ guildId: id, textChannelId: id });
  lavalink.emit("playSong", player("a"), {});
  await settle();
  lavalink.emit("playSong", player("b"), {});
  await settle();

  queues.a.currentTime = 30;
  queues.b.currentTime = 30;
  t.mock.timers.tick(10_000);
  await settle();
  assert.equal(messages.a[0].edits.length + messages.b[0].edits.length, 0);
  queues.a.volume = 90;
  queues.a.currentTime = 40;
  queues.b.currentTime = 40;
  t.mock.timers.tick(10_000);
  await settle();
  assert.equal(messages.a[0].edits.length, 1);

  const replies = [];
  messages.b[0].collector.emit("collect", {
    customId: "3", guildId: "b", guild: { id: "b" }, isButton: () => true, reply: async (payload) => { replies.push(payload); },
    member: { id: "1", guild: { id: "b", roles: { cache: new Map() } }, voice: { channel: {} }, user: { tag: "x", displayAvatarURL: () => "https://a.example/a.png" } },
  });
  await settle();
  assert.deepEqual(calls, ["b"]);
  assert.equal(replies.length, 1);
  assert.equal(messages.b[0].edits.length, 1);

  lavalink.emit("finishSong", player("a"), { info: { identifier: "um" } });
  await settle();
  assert.match(JSON.stringify(messages.a[0].edits.at(-1).components[0].toJSON()), /Tocou/);
  assert.equal(messages.a[0].collector.stopped, true);
  lavalink.emit("finishSong", player("b"), { info: { identifier: "outra" } });
  await settle();
  assert.equal(messages.b[0].edits.length, 1);
});
