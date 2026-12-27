const assert = require("node:assert/strict");
const { test } = require("node:test");
const { needsPanelChannel, pickPanelChannel, rememberPanelChannel } = require("../handlers/panelChannel");

function setup(settings = {}) {
  const guild = { id: "g", members: { me: { id: "king" } }, channels: { cache: new Map() } };
  const add = (id, name, { type = 0, hiddenFrom = [], rawPosition = 0 } = {}) => {
    const channel = { id, name, type, rawPosition, guild, send: () => {}, permissionsFor: (who) => ({ has: () => !hiddenFrom.includes(who.id) }) };
    guild.channels.cache.set(id, channel);
    return channel;
  };
  const voiceChannel = add("voz", "Sala de música", { type: 2 });
  voiceChannel.members = new Map([["ana", { id: "ana", user: {} }], ["bot", { id: "bot", user: { bot: true } }]]);
  const client = { channels: guild.channels, settings: { get: (_guild, key) => settings[key], set: (_guild, value, key) => { settings[key] = value; } } };
  return { add, client, guild, settings, voiceChannel, pick: () => pickPanelChannel({ client, guild, voiceChannel }).id };
}

test("o painel vai para um canal de texto que quem ouve consegue ver", () => {
  const { add, pick } = setup();
  assert.equal(pick(), "voz");
  add("regras", "regras");
  assert.equal(pick(), "voz");
  add("geral", "geral", { rawPosition: 2 });
  assert.equal(pick(), "geral");
  add("musica", "🎵-música", { rawPosition: 9 });
  assert.equal(pick(), "musica");
  add("privado", "comandos-staff", { rawPosition: 1, hiddenFrom: ["ana"] });
  add("mudo", "bot-mudo", { rawPosition: 1, hiddenFrom: ["king"] });
  assert.equal(pick(), "musica");
});

test("os canais do bot vêm primeiro, e depois o último em que pediram música", () => {
  const { add, client, pick, settings, voiceChannel } = setup();
  add("musica", "música");
  rememberPanelChannel(client, add("jogos", "jogos"));
  rememberPanelChannel(client, voiceChannel);
  assert.equal(pick(), "jogos");
  add("central", "central");
  settings.botchannel = ["apagado", "central"];
  assert.equal(pick(), "central");
});

test("um painel que já está à vista não muda de canal", () => {
  const { add, client, guild, voiceChannel } = setup();
  add("geral", "geral");
  const needs = (textChannelId) => needsPanelChannel({ client, guild, voiceChannel, player: { textChannelId } });
  assert.equal(needs("geral"), false);
  assert.equal(needs("voz"), true);
  assert.equal(needs("apagado"), true);
});
