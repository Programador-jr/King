const test = require("node:test");
const assert = require("node:assert/strict");
const { renderMessage, renderText } = require("../dashboard/discordMessage");
const demos = require("../dashboard/homeDemos.json");

test("o texto do Discord vira HTML sem deixar passar marcação", () => {
  const html = renderText('<script>x</script> **forte** <@100000000000000005> <:moeda:123456789012345678>\n-# menor', { "100000000000000005": "ana" });
  assert.ok(!html.includes("<script>"));
  assert.match(html, /<b>forte<\/b> <span class="dc-mention">@ana<\/span> <img class="dc-emoji" src="https:\/\/cdn\.discordapp\.com\/emojis\/123456789012345678\.webp/);
  assert.match(html, /<small>menor<\/small>/);
});

test("as mensagens da página inicial aparecem completas", () => {
  assert.deepEqual(Object.keys(demos), ["jogos", "moedas", "musica", "moderacao", "tickets"]);
  assert.match(renderMessage(demos.jogos), /Blackjack[\s\S]*Comprar[\s\S]*Parar/);
  assert.match(renderMessage(demos.musica), /player_pause\.png[\s\S]*Fila ao vivo[\s\S]*Mais opções/);
  assert.match(renderMessage(demos.moderacao), /#42/);
});
