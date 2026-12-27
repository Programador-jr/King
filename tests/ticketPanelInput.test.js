const test = require("node:test");
const assert = require("node:assert/strict");
const { buildPanelMessage, withButtonIds } = require("../dashboard/ticketPanelInput");

test("cada botão do painel recebe um id próprio, e os escolhidos à mão continuam", () => {
  const buttons = withButtonIds("panel-1", [{ label: "A" }, { label: "B", customId: "create_ticket" }, { label: "C", customId: "meu-botao" }]);
  assert.deepEqual(buttons.map(({ customId }) => customId), ["create_ticket_panel-1", "ticket-panel:panel-1:1", "meu-botao"]);
});

test("os ids automáticos acompanham a nova posição quando um botão sai", () => {
  const [first] = withButtonIds("panel-1", [{ label: "B", customId: "ticket-panel:panel-1:1" }]);
  assert.equal(first.customId, "create_ticket_panel-1");
});

test("a mensagem do painel leva os campos do embed e ignora os sem nome", () => {
  const message = buildPanelMessage({
    embeds: [{ title: "Tickets", color: "#00BFFF", fields: [{ name: "Horário", value: "9h", inline: true }, { name: "", value: "x" }] }],
    buttons: [{ label: "Abrir", style: "SUCCESS", customId: "a" }],
  });
  assert.deepEqual(message.embeds[0].toJSON().fields, [{ name: "Horário", value: "9h", inline: true }]);
  assert.equal(message.components[0].toJSON().components[0].custom_id, "a");
  assert.deepEqual(buildPanelMessage({ embeds: [{ title: "x" }], buttons: [] }).components, []);
});
