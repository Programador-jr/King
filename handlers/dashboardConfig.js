const os = require("node:os");
const dashboardSettings = require("../dashboard/settings.json");

const DOMAIN_KEYS = ["DASHBOARD_DOMAIN", "WEB_URL", "PUBLIC_URL", "APP_URL", "RENDER_EXTERNAL_URL"];

const trim = (value) => String(value ?? "").trim();
const hasProtocol = (value) => /^[a-z][a-z0-9+.-]*:\/\//i.test(value);
const stripTrailingSlash = (value) => String(value || "").replace(/\/+$/, "");

const ensureProtocol = (value, fallbackProtocol = "http") => {
  const raw = trim(value);
  if (!raw) return "";
  return stripTrailingSlash(hasProtocol(raw) ? raw : `${fallbackProtocol}://${raw}`);
};

const readFirstEnv = (keys) => {
  for (const key of keys) {
    const value = trim(process.env[key]);
    if (value) return value;
  }
  return "";
};

const isPlaceholder = (value) => {
  const normalized = trim(value).toLowerCase();
  return !normalized || normalized.includes("your-domain.com");
};

const toPort = (value, fallback) => {
  const parsed = Number(value);
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  return fallback;
};

// Adaptadores de VPN, Docker e maquinas virtuais: o endereco deles nao serve para outros aparelhos da rede.
const VIRTUAL_INTERFACE = /docker|^br-|^veth|vethernet|wsl|hyper-v|virtualbox|vbox|vmware|vmnet|virbr|tailscale|zerotier|hamachi|radmin|wireguard|^wg\d|^tun|^tap|^utun|vpn|loopback/i;

const rankPrivateIp = (address) => {
  if (address.startsWith("192.168.")) return 0;
  if (address.startsWith("10.")) return 1;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(address)) return 2;
  return 3;
};

/** IPv4 desta maquina na rede local, ou "" quando ela esta sem rede. */
const getLocalNetworkIp = (interfaces = os.networkInterfaces()) => {
  const candidates = Object.entries(interfaces).flatMap(([name, addresses]) => (addresses || [])
    .filter((entry) => entry.family === "IPv4" && !entry.internal && !entry.address.startsWith("169.254."))
    .map(({ address }) => ({ address, virtual: VIRTUAL_INTERFACE.test(name) })));
  candidates.sort((a, b) => a.virtual - b.virtual || rankPrivateIp(a.address) - rankPrivateIp(b.address));
  return candidates[0]?.address || "";
};

const isAuto = (value) => trim(value).toLowerCase() === "auto";

const getDashboardPort = (settings = dashboardSettings) => {
  const envPort = readFirstEnv(["DASHBOARD_PORT", "PORT"]);
  const settingsPort = settings?.config?.http?.port;
  return toPort(envPort || settingsPort, 5000);
};

const toHttpAddress = (host, settings) => {
  const port = getDashboardPort(settings);
  return `http://${host}${port === 80 ? "" : `:${port}`}`;
};

const getDashboardBaseUrl = (settings = dashboardSettings) => {
  const envDomain = readFirstEnv(DOMAIN_KEYS);
  const settingsDomain = trim(settings?.website?.domain);
  const raw = envDomain || settingsDomain;
  if (isAuto(raw)) return toHttpAddress(getLocalNetworkIp() || "127.0.0.1", settings);
  if (isPlaceholder(raw)) return "";
  const fallbackProtocol = trim(process.env.DASHBOARD_PROTOCOL) || "http";
  return ensureProtocol(raw, fallbackProtocol);
};

const getExplicitCallback = (settings) => {
  const callback = readFirstEnv(["DASHBOARD_CALLBACK"]) || trim(settings?.config?.callback);
  return isAuto(callback) ? "" : callback;
};

/** Sem callback fixo e com o dominio em "auto", o callback acompanha o endereco aberto no navegador. */
const isDashboardCallbackAuto = (settings = dashboardSettings) => {
  const domain = readFirstEnv(DOMAIN_KEYS) || settings?.website?.domain;
  return isPlaceholder(getExplicitCallback(settings)) && isAuto(domain);
};

const getDashboardCallbackUrl = (settings = dashboardSettings) => {
  const explicitCallback = getExplicitCallback(settings);
  const fallbackProtocol = trim(process.env.DASHBOARD_PROTOCOL) || "http";
  if (!isPlaceholder(explicitCallback)) {
    return ensureProtocol(explicitCallback, fallbackProtocol);
  }
  const base = getDashboardBaseUrl(settings);
  if (!base) return "";
  return `${base}/callback`;
};

/** Enderecos para mostrar no log quando o painel sobe. */
const getDashboardAddresses = (settings = dashboardSettings) => {
  const networkIp = getLocalNetworkIp();
  const addresses = [
    { label: "Neste computador", address: toHttpAddress("localhost", settings) },
    networkIp && { label: "Outros aparelhos da rede", address: toHttpAddress(networkIp, settings) },
    { label: "Endereço configurado", address: getDashboardBaseUrl(settings) },
  ].filter((entry) => entry && entry.address);
  return addresses.filter((entry, index) => addresses.findIndex(({ address }) => address === entry.address) === index);
};

const getDashboardSupportUrl = (settings = dashboardSettings) => {
  const explicitSupport = readFirstEnv(["DASHBOARD_SUPPORT_URL"]) || trim(settings?.website?.support);
  if (!explicitSupport) return "";
  return ensureProtocol(explicitSupport, "https");
};

module.exports = {
  getDashboardPort,
  getDashboardAddresses,
  getDashboardBaseUrl,
  getDashboardCallbackUrl,
  getDashboardSupportUrl,
  getLocalNetworkIp,
  isDashboardCallbackAuto,
};
