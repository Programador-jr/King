/** Rastreio de uso do bot, por /, por prefixo ou por botão. Nunca atrasa nem derruba o comando. */
const UsageEvent = require("../databases/usageEvent");
const { addCommandUsed } = require("../databases/mongodb");

/** Grupos de / cujos nomes repetem os de outros comandos: "/playlist tocar" não é "play". */
const GROUPS_WITH_OWN_NAMES = new Set(["playlist", "dev"]);

const save = (event) => UsageEvent.create(event)
  .catch((error) => console.error("[Uso] Falha ao registrar:", error?.message || error));

/** Junta apelidos e versões: "p", "play" e "/music play" contam como "play". */
function commandName(client, name, group) {
  if (GROUPS_WITH_OWN_NAMES.has(group)) return `${group} ${name}`;
  return client.commands.get(name)?.name || client.aliases.get(name) || name;
}

function recordCommand(client, { name, group = null, source, userId, guildId = null }) {
  const canonical = commandName(client, name, group);
  if (guildId) addCommandUsed(guildId, canonical);
  return save({ type: "command", name: canonical, source, userId, guildId });
}

const recordGamePlayed = (userId, game) => save({ type: "game", name: game, userId });

module.exports = { commandName, recordCommand, recordGamePlayed };
