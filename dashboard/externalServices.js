const DISCORD_STATUS_URL = "https://discordstatus.com/api/v2/components.json";
const DISCORD_COMPONENTS = { API: "Discord (API)", Gateway: "Discord (conexão)", Voice: "Discord (voz)" };
const DISCORD_STATES = {
  operational: "operational",
  under_maintenance: "maintenance",
  degraded_performance: "degraded",
  partial_outage: "degraded",
  major_outage: "outage",
};

// Estes nao tem uma pagina de status que possa ser consultada, entao so da para saber se respondem.
const REACHABLE_SERVICES = [
  { name: "YouTube", url: "https://www.youtube.com/generate_204" },
  { name: "Spotify", url: "https://api.spotify.com/v1" },
  { name: "SoundCloud", url: "https://soundcloud.com" },
  { name: "Vagalume", url: "https://www.vagalume.com.br" },
  { name: "Top.gg", url: "https://top.gg" },
];

async function checkDiscord(request) {
  try {
    const response = await request(DISCORD_STATUS_URL, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const { components } = await response.json();
    return Object.entries(DISCORD_COMPONENTS).map(([component, name]) => ({
      name,
      state: DISCORD_STATES[components.find((item) => item.name === component && !item.group_id)?.status] || "unknown",
    }));
  } catch {
    return Object.values(DISCORD_COMPONENTS).map((name) => ({ name, state: "unknown" }));
  }
}

async function checkReachable({ name, url }, request) {
  try {
    const response = await request(url, { method: "HEAD", signal: AbortSignal.timeout(5000) });
    // Respostas 4xx mostram que o servico esta no ar, so nao aceita visitas sem credencial.
    return { name, state: response.status < 500 ? "reachable" : "outage" };
  } catch {
    return { name, state: "outage" };
  }
}

/** Devolve sempre o ultimo resultado conhecido; a pagina so espera na primeira consulta. */
function createExternalServices({ request = fetch, cacheMs = 5 * 60 * 1000, now = Date.now } = {}) {
  let latest = null;
  let pending = null;
  let expiresAt = -Infinity;
  return async function getExternalServices() {
    if (!pending && now() >= expiresAt) {
      pending = Promise.all([checkDiscord(request), ...REACHABLE_SERVICES.map((service) => checkReachable(service, request))])
        .then((results) => {
          latest = results.flat();
          expiresAt = now() + cacheMs;
          pending = null;
          return latest;
        });
    }
    return latest || pending;
  };
}

module.exports = { createExternalServices };
