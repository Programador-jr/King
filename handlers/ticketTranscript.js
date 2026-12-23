/** Transcrição de tickets em um único arquivo HTML, sem scripts nem recursos externos. */
const PAGE = 100;
const MAX_MESSAGES = 2000;
/** O limite de anexo do Discord sem impulsos é 10 MB. */
const MAX_BYTES = 8 * 1024 * 1024;
const TIME_ZONE = "America/Sao_Paulo";

const HTML_ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => HTML_ENTITIES[char]);
const formatDate = (value) => (value
  ? new Date(value).toLocaleString("pt-BR", { timeZone: TIME_ZONE, dateStyle: "short", timeStyle: "short" })
  : "-");
const httpsOnly = (url) => (/^https:\/\//i.test(String(url || "")) ? String(url) : null);
const values = (collection) => (collection ? [...collection.values()] : []);

/** Troca menções e emojis do Discord por nomes legíveis. Devolve HTML já escapado. */
function renderText(text, message) {
  const names = message?.mentions;
  const readable = String(text || "")
    .replace(/<@!?(\d+)>/g, (raw, id) => {
      const user = names?.users?.get(id);
      return user ? `@${user.username}` : raw;
    })
    .replace(/<@&(\d+)>/g, (raw, id) => {
      const role = message?.guild?.roles?.cache?.get(id);
      return role ? `@${role.name}` : raw;
    })
    .replace(/<#(\d+)>/g, (raw, id) => {
      const channel = message?.guild?.channels?.cache?.get(id);
      return channel ? `#${channel.name}` : raw;
    })
    .replace(/<a?(:\w+:)\d+>/g, "$1")
    .replace(/<t:(\d+)(?::\w)?>/g, (_raw, seconds) => formatDate(Number(seconds) * 1000));
  return escapeHtml(readable);
}

function renderEmbed(embed, message) {
  const data = embed?.data || embed || {};
  const parts = [
    data.title && `<strong>${renderText(data.title, message)}</strong>`,
    data.description && `<div>${renderText(data.description, message)}</div>`,
    ...(data.fields || []).map((field) => `<div><b>${renderText(field.name, message)}:</b> ${renderText(field.value, message)}</div>`),
  ].filter(Boolean);
  return parts.length ? `<div class="embed">${parts.join("")}</div>` : "";
}

function renderMessage(message) {
  const author = message.author || {};
  const attachments = values(message.attachments).map((file) => {
    const name = escapeHtml(file.name || "anexo");
    const url = httpsOnly(file.url);
    return `<div class="file">Anexo: ${url ? `<a href="${escapeHtml(url)}" rel="noopener noreferrer">${name}</a>` : name}</div>`;
  });
  const stickers = values(message.stickers).map((sticker) => `<div class="file">Figurinha: ${escapeHtml(sticker.name)}</div>`);
  return `<article><header><b>${escapeHtml(author.tag || author.username || "Desconhecido")}</b>${author.bot ? " <small>bot</small>" : ""} `
    + `<time>${formatDate(message.createdTimestamp)}</time>${message.editedTimestamp ? " <small>editada</small>" : ""}</header>`
    + (message.content ? `<div class="text">${renderText(message.content, message)}</div>` : "")
    + (message.embeds || []).map((embed) => renderEmbed(embed, message)).join("")
    + attachments.join("") + stickers.join("") + "</article>";
}

/** Mensagens da mais antiga para a mais nova. `truncated` avisa que as primeiras ficaram de fora. */
async function fetchMessages(channel) {
  const messages = [];
  let before;
  while (messages.length < MAX_MESSAGES) {
    const page = values(await channel.messages.fetch({ limit: PAGE, ...(before && { before }) }));
    messages.push(...page);
    if (page.length < PAGE) return { messages: messages.reverse(), truncated: false };
    before = page.at(-1).id;
  }
  return { messages: messages.reverse(), truncated: true };
}

function renderTranscript({ ticket, guildName, messages, truncated = false, maxBytes = MAX_BYTES }) {
  // De trás para a frente, para o que sobrar no limite ser o fim da conversa.
  const rows = [];
  let size = 0;
  let cut = truncated;
  for (const message of [...messages].reverse()) {
    const row = renderMessage(message);
    size += Buffer.byteLength(row);
    if (size > maxBytes) {
      cut = true;
      break;
    }
    rows.push(row);
  }
  const info = [
    ["Servidor", guildName],
    ["Aberto por", ticket.userTag],
    ["Motivo", ticket.reason],
    ["Aberto em", formatDate(ticket.createdAt)],
    ["Fechado por", ticket.closedByTag],
    ["Fechado em", formatDate(ticket.closedAt)],
    ["Mensagens", rows.length],
  ].map(([name, value]) => `<dt>${name}</dt><dd>${escapeHtml(value ?? "-")}</dd>`).join("");

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>Ticket #${Number(ticket.ticketNumber)}</title>
<style>
body{margin:0 auto;max-width:860px;padding:24px 16px;background:#11161d;color:#e6e9ef;font:15px/1.5 system-ui,sans-serif}
h1{font-size:1.4rem;margin:0 0 12px}a{color:#8ea1ff}small,time,dt,.note{color:#98a2b3}
dl{display:grid;grid-template-columns:max-content 1fr;gap:4px 16px;margin:0 0 20px}dd{margin:0;overflow-wrap:anywhere}
article{padding:10px 0;border-top:1px solid #29313d}time{font-size:.82rem;margin-left:6px}
.text,.embed div{white-space:pre-wrap;overflow-wrap:anywhere}.embed{margin-top:6px;padding:8px 12px;border-left:3px solid #5865f2;background:#1a212b;border-radius:4px}
</style>
</head>
<body>
<h1>Ticket #${Number(ticket.ticketNumber)}</h1>
<dl>${info}</dl>
<p class="note">Horários de Brasília. Os links de anexos são do Discord e param de funcionar depois de um tempo.${cut ? " As mensagens mais antigas ficaram de fora por causa do tamanho." : ""}</p>
${rows.reverse().join("\n")}
</body>
</html>
`;
}

/** Arquivo pronto para anexar, ou null se o canal não puder ser lido. */
async function createTranscript(channel, ticket, guild) {
  if (!channel?.messages?.fetch || !ticket) return null;
  const { messages, truncated } = await fetchMessages(channel);
  const html = renderTranscript({ ticket, guildName: guild.name, messages, truncated });
  return { name: `ticket-${ticket.ticketNumber}.html`, buffer: Buffer.from(html, "utf8") };
}

module.exports = { createTranscript, renderTranscript };
