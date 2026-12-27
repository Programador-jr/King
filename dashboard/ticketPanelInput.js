const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } = require("discord.js");
const { makePanelButtonCustomId } = require("../handlers/ticketPanelIdentity");

const resolveDashboardButtonStyle = (style) => {
  const styles = {
    PRIMARY: ButtonStyle.Primary,
    SECONDARY: ButtonStyle.Secondary,
    SUCCESS: ButtonStyle.Success,
    DANGER: ButtonStyle.Danger,
  };
  return styles[String(style || "PRIMARY").toUpperCase()] || ButtonStyle.Primary;
};

/** Os ids automáticos seguem a posição do botão: dois botões com o mesmo id fazem o Discord recusar a mensagem. */
const withButtonIds = (panelId, buttons) => (buttons || []).map((button, index) => {
  const isAutomatic = !button.customId || /^(create_ticket(_|$)|ticket-panel:)/.test(button.customId);
  if (!isAutomatic) return button;
  return { ...button, customId: index === 0 ? `create_ticket_${panelId}` : makePanelButtonCustomId(panelId, index) };
});

/** Mensagem do Discord de um painel, usada ao criar e ao reenviar. */
const buildPanelMessage = ({ embeds, buttons }) => {
  const withIcon = (key, value, icon) => ({ [key]: value, ...(icon && { iconURL: icon }) });
  const messageEmbeds = (embeds || []).map((embed) => {
    const built = new EmbedBuilder();
    if (embed.color) built.setColor(embed.color);
    if (embed.title) built.setTitle(embed.title);
    if (embed.description) built.setDescription(embed.description);
    if (embed.url) built.setURL(embed.url);
    if (embed.image) built.setImage(embed.image);
    if (embed.thumbnail) built.setThumbnail(embed.thumbnail);
    if (embed.author?.name) built.setAuthor({ ...withIcon("name", embed.author.name, embed.author.icon_url), ...(embed.author.url && { url: embed.author.url }) });
    if (embed.footer?.text) built.setFooter(withIcon("text", embed.footer.text, embed.footer.icon_url));
    const fields = (embed.fields || []).filter((field) => field?.name).map((field) => ({ name: field.name, value: field.value || "\u200b", inline: Boolean(field.inline) }));
    if (fields.length) built.addFields(fields);
    return built;
  });
  const row = new ActionRowBuilder();
  for (const button of buttons || []) {
    const built = new ButtonBuilder().setCustomId(button.customId).setLabel(button.label || "Abrir ticket").setStyle(resolveDashboardButtonStyle(button.style));
    if (button.emoji) built.setEmoji(button.emoji);
    row.addComponents(built);
  }
  return { embeds: messageEmbeds, components: row.components.length ? [row] : [] };
};

const normalizePanelLogsInput = (logsInput) => {
  const source = logsInput && typeof logsInput === "object" ? logsInput : {};
  const normalizeEntry = (entryInput) => {
    const entry = entryInput && typeof entryInput === "object" ? entryInput : {};
    return {
      enabled: Boolean(entry.enabled),
      type: entry.type === "webhook" ? "webhook" : "channel",
      channelId: String(entry.channelId || "").trim(),
      webhookUrl: String(entry.webhookUrl || "").trim(),
      message: String(entry.message || "").trim()
    };
  };
  return {
    open: normalizeEntry(source.open),
    close: normalizeEntry(source.close)
  };
};

const resolveValidatedPanelLogEntry = async (guild, entry, label) => {
  const normalized = {
    enabled: Boolean(entry.enabled),
    type: entry.type === "webhook" ? "webhook" : "channel",
    channelId: null,
    webhookUrl: null,
    message: entry.message || null
  };

  if (!normalized.enabled) {
    return { ok: true, value: normalized };
  }

  if (normalized.type === "channel") {
    if (!entry.channelId) {
      return { ok: false, message: `Selecione o canal do log de ${label}.` };
    }
    let ch = guild.channels.cache.get(entry.channelId);
    if (!ch) {
      try { ch = await guild.channels.fetch(entry.channelId); } catch (e) {}
    }
    if (!ch || typeof ch.isTextBased !== "function" || !ch.isTextBased()) {
      return { ok: false, message: `Canal de log de ${label} inválido.` };
    }
    normalized.channelId = entry.channelId;
    return { ok: true, value: normalized };
  }

  if (!entry.webhookUrl || !entry.webhookUrl.startsWith("https://discord.com/api/webhooks/")) {
    return { ok: false, message: `Webhook de log de ${label} inválido.` };
  }
  normalized.webhookUrl = entry.webhookUrl;
  return { ok: true, value: normalized };
};

const resolveValidatedPanelLogs = async (guild, logsInput) => {
  const normalized = normalizePanelLogsInput(logsInput);
  const openResult = await resolveValidatedPanelLogEntry(guild, normalized.open, "abertura");
  if (!openResult.ok) return openResult;
  const closeResult = await resolveValidatedPanelLogEntry(guild, normalized.close, "fechamento");
  if (!closeResult.ok) return closeResult;
  return {
    ok: true,
    value: {
      open: openResult.value,
      close: closeResult.value
    }
  };
};

module.exports = { buildPanelMessage, withButtonIds, resolveDashboardButtonStyle, resolveValidatedPanelLogs };
