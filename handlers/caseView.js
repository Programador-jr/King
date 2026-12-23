/** Textos dos casos de moderação para os comandos de consulta. */
const { CASE_TYPES } = require("./caseStore");
const { formatDuration } = require("./moderationUtils");

const APPEALS = { pending: "em análise", accepted: "aceita", denied: "negada" };
const timestamp = (date, style = "f") => `<t:${Math.floor(new Date(date).getTime() / 1000)}:${style}>`;

/** Aceita "12" e "#12". */
const parseCaseNumber = (input) => {
  const match = String(input ?? "").trim().match(/^#?(\d{1,9})$/);
  return match && Number(match[1]) > 0 ? Number(match[1]) : null;
};

const caseDetails = (record) => [
  { name: "Usuário", value: `${record.userTag} (<@${record.userId}>)`, inline: true },
  { name: "Moderador", value: `${record.moderatorTag} (<@${record.moderatorId}>)`, inline: true },
  { name: "Data", value: timestamp(record.createdAt), inline: true },
  ...(record.durationMs ? [{ name: "Duração", value: formatDuration(record.durationMs), inline: true }] : []),
  { name: "Situação", value: record.revokedAt ? `Revogado por ${record.revokedByTag} em ${timestamp(record.revokedAt)}` : "Válido", inline: true },
  ...(record.appeal ? [{
    name: "Apelação",
    value: `${APPEALS[record.appeal.status]}${record.appeal.ticketNumber ? ` (ticket #${record.appeal.ticketNumber})` : ""}`,
    inline: true,
  }] : []),
  { name: "Motivo", value: record.reason, inline: false },
];

const caseLine = (record) => {
  const reason = record.reason.length > 120 ? `${record.reason.slice(0, 119)}…` : record.reason;
  const status = record.revokedAt ? " (revogado)" : "";
  return `**#${record.number}** ${CASE_TYPES[record.type].label}${status} ${timestamp(record.createdAt, "d")}: ${reason}`;
};

module.exports = { caseDetails, caseLine, parseCaseNumber };
