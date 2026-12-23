const assert = require("node:assert/strict");
const { test } = require("node:test");
require("../handlers/discordCompat");
const onMemberAdd = require("../events/guild/guildMemberAdd");
const { normalizeWelcome, WELCOME_DEFAULTS } = require("../handlers/welcome");
const { createSettingsStore } = require("./helpers/settingsStore");

function setup({ bot = false, violation = null, settingsDoc = {} } = {}) {
  const sent = [];
  const settings = createSettingsStore();
  settings.set("guild", { welcomeEnabled: true, welcomeChannelId: "canal", ...settingsDoc });
  const channel = { isTextBased: () => true, send: async (payload) => sent.push(payload) };
  const member = {
    id: "42", user: { id: "42", username: "ana$&", tag: "ana", bot }, kick: async () => {},
    guild: { id: "guild", name: "Reino", memberCount: 10, channels: { cache: new Map([["canal", channel]]) } },
  };
  const client = { settings, automodHandler: { checkNewAccount: async () => violation, logViolation: async () => {} } };
  return { client, member, sent };
}

test("envia a mensagem com os dados de quem entrou", async () => {
  const { client, member, sent } = setup({ settingsDoc: { welcomeTitle: "Oi {user}", welcomeMessage: "{user} {username} {server} {count} {outro}" } });
  await onMemberAdd(client, member);
  assert.equal(sent[0].embeds[0].data.title, "Oi ana$&");
  assert.equal(sent[0].embeds[0].data.description, "<@42> ana$& Reino 10 {outro}");
  assert.deepEqual(sent[0].allowedMentions, { users: ["42"] });
});

test("não envia desligada, para bots, nem para contas expulsas pelo AutoMod", async (t) => {
  t.mock.method(console, "log", () => {});
  for (const options of [
    { settingsDoc: { welcomeEnabled: false } },
    { settingsDoc: { welcomeChannelId: null } },
    { bot: true },
    { violation: { action: "kick", reason: "conta nova" } },
  ]) {
    const { client, member, sent } = setup(options);
    await onMemberAdd(client, member);
    assert.equal(sent.length, 0);
  }
});

test("normaliza cor inválida, mensagem vazia e tamanho", () => {
  const result = normalizeWelcome({ title: "t".repeat(300), message: "  ", color: "red" });
  assert.equal(result.title.length, 150);
  assert.equal(result.message, WELCOME_DEFAULTS.message);
  assert.equal(result.color, WELCOME_DEFAULTS.color);
});
