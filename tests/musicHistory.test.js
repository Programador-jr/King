const test = require("node:test");
const assert = require("node:assert/strict");
const EconomyDaily = require("../databases/economyDaily");
const { dayKey, getMusicHistory } = require("../handlers/economyProgress");

test("o gráfico do perfil traz um valor por dia, com zero nos dias sem música", async (t) => {
  const today = dayKey();
  const twoDaysAgo = dayKey(new Date(Date.now() - 2 * 24 * 60 * 60 * 1000));
  let filter;
  t.mock.method(EconomyDaily, "find", (query) => {
    filter = query;
    return { lean: async () => [{ day: twoDaysAgo, musicMinutes: 40 }, { day: today }] };
  });
  const history = await getMusicHistory("5");
  assert.equal(history.length, 60);
  assert.deepEqual(filter, { userId: "5", day: { $gte: history[0].day } });
  assert.deepEqual(history.slice(-3).map(({ minutes }) => minutes), [40, 0, 0]);
  assert.equal(history.at(-1).day, today);
  assert.equal(new Set(history.map(({ day }) => day)).size, 60);
});
