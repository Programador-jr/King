const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const { test } = require("node:test");

const root = path.resolve(__dirname, "..");

function run(script, env = {}) {
  const fullEnv = { ...process.env, ...env };
  delete fullEnv.NO_COLOR;
  if (!("FORCE_COLOR" in env)) delete fullEnv.FORCE_COLOR;
  Object.assign(fullEnv, env);
  return spawnSync(process.execPath, ["-e", script], { cwd: root, env: fullEnv, encoding: "utf8" });
}

test("getters de cor continuam funcionando sem o pacote colors", () => {
  const result = run(`
    require('./handlers/consoleColors');
    process.stdout.write(JSON.stringify(["a".red, "b".bold.grey, "c".brightGreen, "d".bgRed, "e".underline]));
  `, { FORCE_COLOR: "1" });
  assert.equal(result.status, 0, result.stderr);
  const [red, boldGrey, brightGreen, bgRed, underline] = JSON.parse(result.stdout);
  assert.equal(red, "\u001b[31ma\u001b[39m");
  const ESC = "\u001b";
  assert.ok(boldGrey.includes(`${ESC}[1m`), boldGrey);
  assert.ok(boldGrey.includes(`${ESC}[90m`), boldGrey);
  assert.ok(brightGreen.includes(`${ESC}[92mc`), brightGreen);
  assert.ok(bgRed.includes(`${ESC}[41md`), bgRed);
  assert.ok(underline.includes(`${ESC}[4me`), underline);
});

test("NO_COLOR desliga as cores e mantem o texto", () => {
  const result = run(`
    require('./handlers/consoleColors');
    process.stdout.write("texto".red.bold);
  `, { NO_COLOR: "1" });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "texto");
});

test("getters nao aparecem ao enumerar strings", () => {
  require("../handlers/consoleColors");
  assert.deepEqual(Object.keys(Object.getPrototypeOf("x")).filter((k) => k === "red"), []);
  for (const key in "x") assert.notEqual(key, "red");
});
