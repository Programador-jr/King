const assert = require("node:assert/strict");
const http = require("node:http");
const { test } = require("node:test");
require("../handlers/discordCompat");
const TicketHandler = require("../handlers/tickets");
const { createTranscript, renderTranscript } = require("../handlers/ticketTranscript");
const { createSettingsStore } = require("./helpers/settingsStore");

const ticket = { ticketNumber: 7, userId: "dono", userTag: "dono", reason: "<b>ajuda</b>", channelId: "canal", createdAt: 1000, closedAt: 61000, closedByTag: "staff" };
const message = (id, content = `mensagem ${id}`) => ({ id: String(id), content, author: { tag: "dono" }, createdTimestamp: id });

function createChannel(messages) {
  return {
    id: "canal",
    messages: {
      fetch: async ({ limit, before }) => {
        const older = messages.filter(({ id }) => !before || Number(id) < Number(before));
        return new Map(older.slice(-limit).reverse().map((item) => [item.id, item]));
      },
    },
  };
}

test("a transcrição traz todas as páginas em ordem", async () => {
  const channel = createChannel(Array.from({ length: 250 }, (_, index) => message(index + 1)));
  const file = await createTranscript(channel, ticket, { name: "Reino" });
  assert.equal(file.name, "ticket-7.html");
  const found = [...file.buffer.toString().matchAll(/>mensagem (\d+)</g)].map(([, id]) => Number(id));
  assert.deepEqual(found, Array.from({ length: 250 }, (_, index) => index + 1));
});

test("o conteúdo das pessoas nunca vira HTML", () => {
  const html = renderTranscript({
    ticket, guildName: "\"><script>1</script>",
    messages: [{
      ...message(1, "<img src=x onerror=alert(1)> <@111111111111111111>"),
      mentions: { users: new Map([["111111111111111111", { username: "<i>ana</i>" }]]) },
      attachments: new Map([["1", { name: "<u>a</u>.png", url: "javascript:alert(1)" }]]),
      embeds: [{ data: { title: "<s>t</s>", description: "ok" } }],
    }],
  });
  assert.doesNotMatch(html, /<(script|img|i|u|s|b)>?[^>]*>(1|ana|a<|t<|ajuda)|<img|javascript:/);
  assert.match(html, /@&lt;i&gt;ana/);
});

test("conversas grandes demais mantêm o fim e avisam", () => {
  const messages = Array.from({ length: 50 }, (_, index) => message(index + 1, "x".repeat(500) + `fim${index + 1}<`));
  const html = renderTranscript({ ticket, guildName: "Reino", messages, maxBytes: 5000 });
  assert.match(html, /fim50&lt;/);
  assert.doesNotMatch(html, /fim1&lt;/);
  assert.match(html, /mais antigas ficaram de fora/);
});

function createHandler(settingsDoc, sendLog) {
  const settings = createSettingsStore();
  settings.set("guild", settingsDoc);
  settings.fetch = async () => {};
  const channels = new Map([
    ["canal", createChannel([message(1, "olá")])],
    ["logs", { isTextBased: () => true, send: sendLog }],
  ]);
  const guild = { id: "guild", name: "Reino", channels: { cache: channels } };
  const client = { settings, guilds: { cache: new Map([["guild", guild]]) } };
  return { handler: new TicketHandler(client), guild };
}

test("o log de fechamento leva a transcrição, ou sai sem ela se não puder anexar", async (t) => {
  t.mock.method(console, "error", () => {});
  const sent = [];
  let canAttach = true;
  const { handler, guild } = createHandler(
    { ticketLogCloseEnabled: true, ticketLogCloseChannel: "logs" },
    async (payload) => {
      if (payload.files && !canAttach) throw new Error("Missing Permissions");
      sent.push(payload);
    },
  );
  await handler.sendCloseLog("guild", ticket, guild, { id: "staff", tag: "staff" });
  assert.match(sent[0].files[0].attachment.toString(), /olá/);
  canAttach = false;
  await handler.sendCloseLog("guild", ticket, guild, { id: "staff", tag: "staff" });
  assert.equal(sent.length, 2);
  assert.equal(sent[1].files, undefined);
});

test("o webhook recebe a transcrição como arquivo", async () => {
  let body = "";
  const server = http.createServer((req, res) => {
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => res.writeHead(204).end());
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { handler, guild } = createHandler({
    ticketLogCloseEnabled: true, ticketLogCloseType: "webhook",
    ticketLogCloseWebhook: `http://127.0.0.1:${server.address().port}/`,
  });
  await handler.sendCloseLog("guild", ticket, guild, { id: "staff", tag: "staff" });
  server.close();
  assert.match(body, /name="payload_json"/);
  assert.match(body, /filename="ticket-7\.html"/);
  assert.match(body, /olá/);
});
