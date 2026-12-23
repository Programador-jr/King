const assert = require("node:assert/strict");
const os = require("node:os");
const { afterEach, beforeEach, test } = require("node:test");
const {
  getDashboardAddresses,
  getDashboardBaseUrl,
  getDashboardCallbackUrl,
  getLocalNetworkIp,
  isDashboardCallbackAuto,
} = require("../handlers/dashboardConfig");

const KEYS = [
  "DASHBOARD_DOMAIN", "WEB_URL", "PUBLIC_URL", "APP_URL", "RENDER_EXTERNAL_URL",
  "DASHBOARD_CALLBACK", "DASHBOARD_PORT", "PORT", "DASHBOARD_PROTOCOL",
];
const original = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));
const ipv4 = (address, internal = false) => ({ family: "IPv4", address, internal });

beforeEach(() => KEYS.forEach((key) => delete process.env[key]));
afterEach(() => KEYS.forEach((key) => {
  if (original[key] === undefined) delete process.env[key];
  else process.env[key] = original[key];
}));

test("escolhe o IP da rede local e ignora adaptadores virtuais", () => {
  assert.equal(getLocalNetworkIp({
    "vEthernet (WSL)": [ipv4("192.168.99.1")],
    docker0: [ipv4("172.17.0.1")],
    lo: [ipv4("127.0.0.1", true)],
    "Wi-Fi": [{ family: "IPv6", address: "fe80::1", internal: false }, ipv4("169.254.3.3"), ipv4("10.0.0.5")],
  }), "10.0.0.5");
  assert.equal(getLocalNetworkIp({ lo: [ipv4("127.0.0.1", true)] }), "");
});

test("auto acompanha a troca de rede sem reiniciar", (t) => {
  Object.assign(process.env, { DASHBOARD_DOMAIN: "auto", DASHBOARD_CALLBACK: "auto", DASHBOARD_PORT: "5000" });
  let address = "192.168.1.7";
  t.mock.method(os, "networkInterfaces", () => ({ Ethernet: address ? [ipv4(address)] : [] }));

  assert.equal(getDashboardBaseUrl(), "http://192.168.1.7:5000");
  address = "10.0.0.20";
  assert.equal(getDashboardBaseUrl(), "http://10.0.0.20:5000");
  assert.equal(getDashboardCallbackUrl(), "http://10.0.0.20:5000/callback");
  assert.equal(isDashboardCallbackAuto(), true);
  address = "";
  assert.equal(getDashboardBaseUrl(), "http://127.0.0.1:5000");
});

test("o log lista os enderecos com IP e porta, sem repetir", (t) => {
  t.mock.method(os, "networkInterfaces", () => ({ Ethernet: [ipv4("192.168.1.7")] }));
  const list = () => getDashboardAddresses().map(({ address }) => address);
  Object.assign(process.env, { DASHBOARD_DOMAIN: "auto", DASHBOARD_PORT: "5000" });
  assert.deepEqual(list(), ["http://localhost:5000", "http://192.168.1.7:5000"]);
  process.env.DASHBOARD_DOMAIN = "https://painel.example";
  assert.deepEqual(list(), ["http://localhost:5000", "http://192.168.1.7:5000", "https://painel.example"]);
});

test("um endereco fixo continua valendo", () => {
  Object.assign(process.env, { DASHBOARD_DOMAIN: "https://painel.example/", DASHBOARD_CALLBACK: "" });
  assert.equal(getDashboardBaseUrl(), "https://painel.example");
  assert.equal(getDashboardCallbackUrl(), "https://painel.example/callback");
  assert.equal(isDashboardCallbackAuto(), false);

  Object.assign(process.env, { DASHBOARD_DOMAIN: "auto", DASHBOARD_CALLBACK: "https://painel.example/callback" });
  assert.equal(getDashboardCallbackUrl(), "https://painel.example/callback");
  assert.equal(isDashboardCallbackAuto(), false);
});
