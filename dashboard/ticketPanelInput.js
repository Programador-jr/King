const { ButtonStyle } = require("discord.js");

const resolveDashboardButtonStyle = (style) => {
  const styles = {
    PRIMARY: ButtonStyle.Primary,
    SECONDARY: ButtonStyle.Secondary,
    SUCCESS: ButtonStyle.Success,
    DANGER: ButtonStyle.Danger,
  };
  return styles[String(style || "PRIMARY").toUpperCase()] || ButtonStyle.Primary;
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
      return { ok: false, message: `Canal de log de ${label} invÃ¡lido.` };
    }
    normalized.channelId = entry.channelId;
    return { ok: true, value: normalized };
  }

  if (!entry.webhookUrl || !entry.webhookUrl.startsWith("https://discord.com/api/webhooks/")) {
    return { ok: false, message: `Webhook de log de ${label} invÃ¡lido.` };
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

module.exports = { resolveDashboardButtonStyle, resolveValidatedPanelLogs };
