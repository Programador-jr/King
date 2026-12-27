/** Desenha em HTML uma mensagem no formato da API do Discord, com o mesmo texto, cores e botões. */
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
const BUTTON_STYLES = { 1: "is-primary", 2: "is-secondary", 3: "is-success", 4: "is-danger", 5: "is-link" };
const COMPONENT = { ROW: 1, BUTTON: 2, SELECT: 3, SECTION: 9, TEXT: 10, THUMBNAIL: 11, SEPARATOR: 14, CONTAINER: 17 };
const toColor = (color) => `#${Number(color || 0).toString(16).padStart(6, "0")}`;

/** Os ícones do player são arquivos do próprio King; os outros emojis vêm do Discord. */
const emojiImage = ({ id, name, animated }) => {
  if (!id) return escapeHtml(name);
  const src = name.startsWith("player_") ? `/images/player/${name}.png` : `https://cdn.discordapp.com/emojis/${id}.${animated ? "gif" : "webp"}?size=48`;
  return `<img class="dc-emoji" src="${escapeHtml(src)}" alt="">`;
};

/** O trecho do Markdown do Discord que o King usa. Tudo é escapado antes. */
function renderText(content, names = {}) {
  const inline = (line) => escapeHtml(line)
    .replace(/&lt;(a?):(\w+):(\d+)&gt;/g, (_match, animated, name, id) => emojiImage({ id, name, animated: Boolean(animated) }))
    .replace(/&lt;@!?(\d+)&gt;/g, (_match, id) => `<span class="dc-mention">@${escapeHtml(names[id] || "alguém")}</span>`)
    .replace(/&lt;t:\d+:R&gt;/g, "em 2 minutos")
    .replace(/\[([^\]]+)\]\((https:[^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
  return String(content).split("\n").map((line) => {
    if (line.startsWith("### ")) return `<strong class="dc-heading">${inline(line.slice(4))}</strong>`;
    if (line.startsWith("-# ")) return `<small>${inline(line.slice(3))}</small>`;
    return `<p>${inline(line)}</p>`;
  }).join("");
}

function renderEmbed(embed, names) {
  const image = (url) => (/^https:/.test(url || "") ? `<img src="${escapeHtml(url)}" alt="">` : "");
  const fields = (embed.fields || []).map((field) => `<div${field.inline ? ' class="is-inline"' : ""}><dt>${renderText(field.name, names)}</dt><dd>${renderText(field.value, names)}</dd></div>`).join("");
  return `<div class="dc-embed" style="--embed: ${toColor(embed.color)}">
    ${embed.thumbnail ? `<div class="dc-thumb">${image(embed.thumbnail.url)}</div>` : ""}
    ${embed.author ? `<div class="dc-author">${image(embed.author.icon_url)}${escapeHtml(embed.author.name)}</div>` : ""}
    ${embed.title ? `<strong class="dc-title">${renderText(embed.title, names)}</strong>` : ""}
    ${embed.description ? renderText(embed.description, names) : ""}
    ${fields ? `<dl>${fields}</dl>` : ""}
    ${embed.footer ? `<div class="dc-footer">${image(embed.footer.icon_url)}${escapeHtml(embed.footer.text)}</div>` : ""}
  </div>`;
}

/** Os botões são só a imagem deles: na página, não fazem nada. */
function renderComponent(component, names) {
  const children = () => (component.components || []).map((child) => renderComponent(child, names)).join("");
  switch (component.type) {
    case COMPONENT.ROW: return `<div class="dc-row" aria-hidden="true">${children()}</div>`;
    case COMPONENT.BUTTON: return `<span class="dc-button ${BUTTON_STYLES[component.style]}">${component.emoji ? emojiImage(component.emoji) : ""}${escapeHtml(component.label)}${component.style === 5 ? '<i class="fas fa-external-link-alt"></i>' : ""}</span>`;
    case COMPONENT.SELECT: return `<span class="dc-select">${escapeHtml(component.placeholder)}<i class="fas fa-chevron-down"></i></span>`;
    case COMPONENT.SECTION: return `<div class="dc-section"><div>${children()}</div>${component.accessory ? renderComponent(component.accessory, names) : ""}</div>`;
    case COMPONENT.TEXT: return `<div class="dc-text">${renderText(component.content, names)}</div>`;
    case COMPONENT.THUMBNAIL: return '<div class="dc-disc"></div>';
    case COMPONENT.SEPARATOR: return "<hr>";
    case COMPONENT.CONTAINER: return `<div class="dc-embed is-container" style="--embed: ${toColor(component.accent_color)}">${children()}</div>`;
    default: return "";
  }
}

const renderMessage = ({ embeds = [], components = [] }, names) => [...embeds.map((embed) => renderEmbed(embed, names)), ...components.map((component) => renderComponent(component, names))].join("");

module.exports = { renderMessage, renderText };
