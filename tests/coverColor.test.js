const test = require("node:test");
const assert = require("node:assert/strict");
const { findColor, getCoverColor } = require("../handlers/coverColor");

const pixels = (...colors) => colors.flatMap(([count, red, green, blue]) => Array.from({ length: count }, () => [red, green, blue, 255])).flat();

test("a cor da capa é a que mais aparece, sem contar preto, branco e cinza", () => {
  const color = findColor(pixels([60, 5, 5, 5], [20, 200, 60, 40], [5, 30, 60, 200], [15, 250, 250, 250]));
  assert.ok(color.hue < 15, String(color.hue));
  assert.ok(color.saturation > 0.5 && color.saturation <= 1);
});

test("capa em preto e branco não tinge o player", () => {
  assert.equal(findColor(pixels([50, 0, 0, 0], [30, 255, 255, 255], [20, 128, 130, 128])), null);
});

test("sem capa em https não há cor", async () => {
  assert.equal(await getCoverColor(null), null);
  assert.equal(await getCoverColor("http://exemplo.com/a.png"), null);
});
