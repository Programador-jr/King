/** Mantém a página do King no Top.gg em dia: número de servidores e lista de comandos. */
const API = "https://top.gg/api/v1/projects/@me";
const CHECK_INTERVAL_MS = 30 * 60 * 1000;
const TIMEOUT_MS = 15 * 1000;
/** Comandos internos não aparecem na página pública. */
const HIDDEN_COMMANDS = new Set(["dev"]);

/** Quem usa o próprio token da API como segredo dos votos não precisa cadastrá-lo de novo. */
function getApiToken(env = process.env) {
  if (env.TOPGG_TOKEN) return env.TOPGG_TOKEN;
  const secret = env.TOPGG_WEBHOOK_AUTH || "";
  return /^eyJ[\w-]+\.[\w-]+\.[\w-]+$/.test(secret) ? secret : null;
}

async function send(token, method, path, body) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Top.gg respondeu ${response.status}`);
}

/** Sem token não faz nada. Uma falha nunca atrapalha o bot: tenta de novo na próxima checagem. */
function startTopggListing(client, { token = getApiToken() } = {}) {
  if (!token) return null;
  let postedServers = null;
  let postedCommands = false;

  const attempt = async (label, task) => {
    try {
      await task();
      console.log(`[TopGG] ${label} na página.`);
      return true;
    } catch (error) {
      console.error(`[TopGG] Falha ao enviar (${label}):`, error?.message || error);
      return false;
    }
  };

  const sync = async () => {
    const servers = client.guilds.cache.size;
    if (servers !== postedServers && await attempt(`${servers} servidores`, () => send(token, "PATCH", "/metrics", { server_count: servers }))) {
      postedServers = servers;
    }
    const commands = (client.publishedCommands || []).filter(({ name }) => !HIDDEN_COMMANDS.has(name));
    if (!postedCommands && commands.length) {
      postedCommands = await attempt(`${commands.length} comandos`, () => send(token, "PUT", "/commands", commands));
    }
  };

  const timer = setInterval(sync, CHECK_INTERVAL_MS);
  timer.unref?.();
  return { ready: sync(), sync, stop: () => clearInterval(timer) };
}

module.exports = { getApiToken, startTopggListing };
