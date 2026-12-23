const net = require("node:net");

const AUDITED_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const REDACTED = "[oculto]";
const MAX_VALUE_LENGTH = 300;
const MAX_CHANGES = 50;
const SECRET_KEY = /webhook(url)?$|token|secret|password/i;
const WEBHOOK_URL = /https?:\/\/(?:\w+\.)?discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/[^\s"'<>\\]+/gi;

// Estado interno do bot: muda sozinho e nao representa uma escolha feita no painel.
const IGNORED_FIELDS = new Set([
  "_id", "__v", "createdAt", "updatedAt", "tickets", "ticketHistory", "ticketCount",
  "openTickets", "closedTickets", "automodInfractions",
]);
const IGNORED_PANEL_FIELDS = new Set(["id", "guildId", "panelId", "createdAt", "updatedAt", "ticketsCreated"]);

// compareSettings: registra antes/depois e ignora envios que nao mudaram nada.
const ROUTES = [
  { pattern: /^\/dev\/action$/, action: "Ação de desenvolvedor", details: ["action", "targetId", "amount", "duration", "reason"] },
  // O primeiro grupo é sempre o servidor; na loja global ele fica vazio.
  { pattern: /^\/dev\/shop()\/items$/, action: "Item global criado", details: ["kind", "name", "price", "emoji", "icon", "image", "amount", "stock"] },
  { pattern: /^\/dev\/shop()\/items\/(\d+)$/, action: "Item global editado", params: ["itemNumber"], details: ["name", "price", "emoji", "icon", "image", "amount", "stock"] },
  { pattern: /^\/dev\/shop()\/items\/(\d+)\/delete$/, action: "Item global removido", params: ["itemNumber"] },
  { pattern: /^\/dashboard\/(\d+)$/, action: "Configurações do servidor", compareSettings: true },
  { pattern: /^\/dashboard\/(\d+)\/settings\/autoplay$/, action: "Autoplay padrão", compareSettings: true },
  { pattern: /^\/dashboard\/(\d+)\/automod$/, action: "Auto-Mod", compareSettings: true },
  { pattern: /^\/dashboard\/(\d+)\/shop\/settings$/, action: "Configurações da loja", compareSettings: true },
  { pattern: /^\/dashboard\/(\d+)\/shop\/items$/, action: "Item da loja criado", details: ["name", "price", "roleId", "stock"] },
  { pattern: /^\/dashboard\/(\d+)\/shop\/items\/(\d+)$/, action: "Item da loja editado", params: ["itemNumber"], details: ["name", "price", "roleId", "stock"] },
  { pattern: /^\/dashboard\/(\d+)\/shop\/items\/(\d+)\/delete$/, action: "Item da loja removido", params: ["itemNumber"] },
  { pattern: /^\/dashboard\/(\d+)\/tickets\/settings$/, action: "Configurações de tickets", compareSettings: true },
  { pattern: /^\/dashboard\/(\d+)\/tickets\/embed$/, action: "Embeds de tickets", compareSettings: true },
  { pattern: /^\/api\/tickets\/(\d+)\/create-panel(?:-advanced)?$/, action: "Painel de tickets criado", details: ["channelId"], includeSettings: true },
  { pattern: /^\/api\/tickets\/(\d+)\/update-panel$/, action: "Painel de tickets editado", details: ["panelId"], includeSettings: true },
  { pattern: /^\/api\/tickets\/(\d+)\/delete-panel$/, action: "Painel de tickets excluído", details: ["panelId"], includeSettings: true },
  { pattern: /^\/api\/tickets\/(\d+)\/resend-panel$/, action: "Painel de tickets reenviado", details: ["panelId"] },
  { pattern: /^\/api\/tickets\/(\d+)\/(\d+)\/close$/, action: "Ticket fechado", params: ["ticketNumber"] },
  { pattern: /^\/api\/tickets\/(\d+)\/(\d+)\/reopen$/, action: "Ticket reaberto", params: ["ticketNumber"] },
  { pattern: /^\/api\/tickets\/(\d+)\/close$/, action: "Ticket fechado", details: ["ticketNumber"] },
  { pattern: /^\/api\/queue\/(\d+)\/control$/, action: "Controle da fila", details: ["action", "index", "to", "volume", "seconds"] },
];
const GUILD_IN_PATH = /^\/(?:dashboard|api\/(?:tickets|queue))\/(\d+)(?:\/|$)/;

function truncateIp(rawIp) {
  const ip = String(rawIp || "").trim().replace(/^::ffff:(?=\d+\.)/i, "").split("%")[0];
  if (net.isIPv4(ip)) return ip.replace(/\.\d+$/, ".0");
  if (!net.isIPv6(ip)) return null;
  const [head, tail] = ip.split("::");
  const headGroups = head ? head.split(":") : [];
  const tailGroups = tail ? tail.split(":") : [];
  const missing = tail === undefined ? 0 : Math.max(0, 8 - headGroups.length - tailGroups.length);
  const groups = [...headGroups, ...Array(missing).fill("0"), ...tailGroups];
  return `${groups.slice(0, 3).join(":")}::`;
}

function isEmpty(value) {
  return value === undefined || value === null || value === "" || value === false
    || (Array.isArray(value) && value.length === 0);
}

function redact(value, key = "") {
  if (value && !isEmpty(value) && SECRET_KEY.test(key)) return REDACTED;
  if (typeof value === "string") return value.replace(WEBHOOK_URL, REDACTED);
  if (Array.isArray(value)) return value.map((item) => redact(item));
  if (value && typeof value === "object" && !(value instanceof Date)) {
    return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, redact(item, name)]));
  }
  return value;
}

function formatValue(value, key) {
  if (value === undefined || value === null || value === "") return null;
  const safe = redact(value, key);
  let text;
  if (typeof safe === "boolean") text = safe ? "sim" : "não";
  else if (Array.isArray(safe) && safe.every((item) => item === null || typeof item !== "object")) text = safe.join(", ");
  else text = typeof safe === "object" ? JSON.stringify(safe) : String(safe);
  if (!text) return null;
  return text.length > MAX_VALUE_LENGTH ? `${text.slice(0, MAX_VALUE_LENGTH - 1)}…` : text;
}

/** Achata ticketPanels em campos por painel para o antes/depois ficar legivel. */
function flattenSettings(settings) {
  const flat = new Map();
  for (const [field, value] of Object.entries(settings || {})) {
    if (IGNORED_FIELDS.has(field)) continue;
    if (field !== "ticketPanels" || !Array.isArray(value)) {
      flat.set(field, { key: field, value });
      continue;
    }
    value.forEach((panel, index) => {
      for (const [name, item] of Object.entries(panel || {})) {
        if (IGNORED_PANEL_FIELDS.has(name)) continue;
        flat.set(`ticketPanels.${panel.id || index}.${name}`, { key: name, value: item });
      }
    });
  }
  return flat;
}

function diffSettings(before, after) {
  const previous = flattenSettings(before);
  const current = flattenSettings(after);
  const changes = [];
  for (const field of new Set([...previous.keys(), ...current.keys()])) {
    const oldEntry = previous.get(field);
    const newEntry = current.get(field);
    if (isEmpty(oldEntry?.value) && isEmpty(newEntry?.value)) continue;
    if (JSON.stringify(oldEntry?.value) === JSON.stringify(newEntry?.value)) continue;
    const key = (newEntry || oldEntry).key;
    changes.push({ field, before: formatValue(oldEntry?.value, key), after: formatValue(newEntry?.value, key) });
  }
  return changes.slice(0, MAX_CHANGES);
}

function matchRoute(path) {
  const normalized = path.length > 1 ? path.replace(/\/+$/, "") : path;
  for (const route of ROUTES) {
    const match = normalized.match(route.pattern);
    if (match) return { ...route, guildId: match[1] || null, pathValues: match.slice(2) };
  }
  return { action: "Outra alteração", guildId: normalized.match(GUILD_IN_PATH)?.[1] || null, pathValues: [] };
}

function collectDetails(route, body) {
  const fromPath = (route.params || []).map((field, index) => ({ field, value: formatValue(route.pathValues[index], field) }));
  const fromBody = (route.details || []).map((field) => ({ field, value: formatValue(body?.[field], field) }));
  return [...fromPath, ...fromBody].filter((entry) => entry.value !== null);
}

/** As rotas do painel sinalizam erro por status, por ?error= no redirect ou por ok/success no JSON. */
function wasSuccessful(res, jsonBody) {
  if (res.statusCode >= 400) return false;
  if (jsonBody?.ok === false || jsonBody?.success === false) return false;
  const location = String(res.getHeader("location") || "");
  if (/[?&]error=/.test(location)) return false;
  return true;
}

function createDashboardAudit({ getSettings, save, ignorePaths = ["/webhooks/topgg", "/logout", "/perfil/comprar", "/perfil/equipar", "/perfil/presentear"], logger = console }) {
  return function dashboardAudit(req, res, next) {
    if (!AUDITED_METHODS.has(req.method) || ignorePaths.includes(req.path)) return next();
    if (!req.isAuthenticated?.() || !req.user?.id) return next();

    // Guardado agora porque o Express altera req.path dentro de routers.
    const { method, path, user } = req;
    const route = matchRoute(path);
    const comparesSettings = Boolean(route.guildId && (route.compareSettings || route.includeSettings));
    // Copia profunda: alguns handlers alteram os paineis de ticket no proprio objeto em cache.
    const before = comparesSettings ? structuredClone(getSettings(route.guildId) || {}) : null;
    const ip = truncateIp(req.ip);

    let jsonBody;
    const originalJson = res.json;
    res.json = function auditedJson(body) {
      jsonBody = body;
      return originalJson.call(this, body);
    };

    res.once("finish", () => {
      void (async () => {
        if (!wasSuccessful(res, jsonBody)) return;
        const changes = comparesSettings ? diffSettings(before, getSettings(route.guildId) || {}) : [];
        if (route.compareSettings && changes.length === 0) return;
        await save({
          userId: String(user.id),
          userTag: user.global_name || user.username || null,
          guildId: route.guildId,
          method,
          route: path.slice(0, 200),
          action: route.action,
          details: collectDetails(route, req.body),
          changes,
          ip,
        });
      })().catch((error) => logger.error("[dashboard][auditoria] Falha ao registrar:", error?.message || error));
    });
    return next();
  };
}

const FIELD_LABELS = {
  prefix: "Prefixo", defaultvolume: "Volume padrão", defaultautoplay: "Autoplay padrão", stay247: "Modo 24/7", defaultfilters: "Filtros padrão",
  djroles: "Cargos de DJ", botchannel: "Canais do bot", musicChannels: "Canais de música", mixDefault: "Mix padrão",
  confessionChannel: "Canal de confissões", moderationRoles: "Cargos de moderação", moderationLogEnabled: "Log de moderação",
  shopLogChannelId: "Canal de compras da loja", itemNumber: "Item", name: "Nome", price: "Preço", roleId: "Cargo", stock: "Estoque", kind: "Tipo", emoji: "Emoji", icon: "Ícone", image: "Imagem",
  appealsEnabled: "Apelações", welcomeEnabled: "Boas-vindas", welcomeChannelId: "Canal de boas-vindas",
  welcomeTitle: "Título das boas-vindas", welcomeMessage: "Mensagem de boas-vindas", welcomeColor: "Cor das boas-vindas",
  moderationLogType: "Tipo do log de moderação", moderationLogChannelId: "Canal do log de moderação",
  moderationLogWebhook: "Webhook do log de moderação", ticketRoles: "Cargos de suporte", ticketWelcomeEmbed: "Embed de abertura",
  ticketCloseEmbed: "Embed de fechamento", automodEnabled: "Auto-Mod ativo", action: "Ação", targetId: "Usuário", amount: "Quantia",
  duration: "Duração", reason: "Motivo", channelId: "Canal", panelId: "Painel", ticketNumber: "Ticket", index: "Posição", to: "Nova posição", volume: "Volume", seconds: "Segundos",
};

/** Troca IDs de cargos e canais pelos nomes do servidor e traduz os campos conhecidos. */
function presentAuditEntries(entries, resolveGuild) {
  return entries.map((entry) => {
    const guild = entry.guildId ? resolveGuild(entry.guildId) : null;
    const withNames = (value) => (value ? value.replace(/\b\d{17,20}\b/g, (id) => {
      const role = guild?.roles?.cache?.get(id);
      if (role) return `@${role.name}`;
      const channel = guild?.channels?.cache?.get(id);
      return channel ? `#${channel.name}` : id;
    }) : value);
    const label = (field) => FIELD_LABELS[field] || field;
    return {
      ...entry,
      guildName: guild?.name || entry.guildId,
      details: (entry.details || []).map((item) => ({ field: label(item.field), value: withNames(item.value) })),
      changes: (entry.changes || []).map((item) => ({
        field: label(item.field), before: withNames(item.before), after: withNames(item.after),
      })),
    };
  });
}

module.exports = { createDashboardAudit, diffSettings, presentAuditEntries, truncateIp };
