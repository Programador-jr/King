/** Lê os argumentos do comando de prefixo: playlist <ação> <nome> [| música ou posição] [--servidor]. */
const ACTION_ALIASES = {
  criar: "criar", create: "criar", nova: "criar",
  adicionar: "adicionar", add: "adicionar",
  tocar: "tocar", play: "tocar",
  listar: "listar", list: "listar", ver: "listar",
  remover: "remover", remove: "remover", apagar: "remover",
};

function parsePlaylistArgs(args) {
  let scope = null;
  const rest = [];
  for (const arg of args) {
    if (arg.toLowerCase() === "--servidor") scope = "servidor";
    else if (arg.toLowerCase() === "--pessoal") scope = "usuario";
    else rest.push(arg);
  }
  const action = ACTION_ALIASES[String(rest.shift() || "").toLowerCase()] || null;
  const text = rest.join(" ");
  const cut = text.indexOf("|");
  const name = (cut < 0 ? text : text.slice(0, cut)).trim();
  const extra = cut < 0 ? "" : text.slice(cut + 1).trim();

  const parsed = { action, scope, name, query: null, position: null };
  if (action === "adicionar") parsed.query = extra || null;
  // Um valor que não é número vira NaN e é recusado, em vez de apagar a playlist inteira.
  if (action === "remover" && cut >= 0) parsed.position = /^\d+$/.test(extra) ? Number(extra) : NaN;
  return parsed;
}

module.exports = { parsePlaylistArgs };
