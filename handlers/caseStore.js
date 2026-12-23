/** Casos de moderação numerados por servidor. */
const { ModerationCase, ModerationCounter } = require("../databases/moderationCases");

const CASE_TYPES = {
  warn: { label: "Aviso", notice: "Você recebeu um aviso" },
  mute: { label: "Silenciamento", notice: "Você foi silenciado" },
  kick: { label: "Expulsão", notice: "Você foi expulso" },
  ban: { label: "Banimento", notice: "Você foi banido" },
};

const PAGE_SIZE = 10;

/** O $inc é atômico: dois casos criados juntos nunca recebem o mesmo número. */
async function nextNumber(guildId) {
  const increment = () => ModerationCounter.findOneAndUpdate(
    { _id: guildId },
    { $inc: { lastNumber: 1 } },
    { upsert: true, returnDocument: "after" },
  ).lean();
  // Na primeira vez, dois upserts simultâneos podem colidir; o segundo só precisa repetir.
  const counter = await increment().catch((error) => {
    if (error?.code === 11000) return increment();
    throw error;
  });
  return counter.lastNumber;
}

async function createCase(guildId, data) {
  const number = await nextNumber(guildId);
  const created = await ModerationCase.create({ ...data, guildId, number });
  return created.toObject();
}

const deleteCase = (guildId, number) => ModerationCase.deleteOne({ guildId, number });
const getCase = (guildId, number) => ModerationCase.findOne({ guildId, number }).lean();

async function listCases(guildId, userId, page = 1) {
  const filter = { guildId, userId };
  const total = await ModerationCase.countDocuments(filter);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const current = Math.min(Math.max(1, page), pages);
  const cases = await ModerationCase.find(filter)
    .sort({ number: -1 }).skip((current - 1) * PAGE_SIZE).limit(PAGE_SIZE).lean();
  return { cases, total, page: current, pages };
}

/** Marca como revogados os casos ativos que combinam com o filtro (type e/ou number). */
const revokeCases = (guildId, filter, revokedByTag) => ModerationCase.updateMany(
  { ...filter, guildId, revokedAt: null },
  { $set: { revokedAt: new Date(), revokedByTag } },
);

const hasNewerActiveCase = async ({ guildId, userId, type, number }) => Boolean(
  await ModerationCase.exists({ guildId, userId, type, number: { $gt: number }, revokedAt: null }),
);

/** Reserva a apelação. Devolve null quando o caso já foi apelado, revogado ou não é da pessoa. */
const claimAppeal = (guildId, number, userId, text) => ModerationCase.findOneAndUpdate(
  { guildId, number, userId, revokedAt: null, appeal: { $exists: false } },
  { $set: { appeal: { status: "pending", text } } },
  { returnDocument: "after" },
).lean();

const releaseAppeal = (guildId, number) => ModerationCase.updateOne({ guildId, number }, { $unset: { appeal: 1 } });

const setAppealTicket = (guildId, number, ticketNumber) => ModerationCase.updateOne(
  { guildId, number },
  { $set: { "appeal.ticketNumber": ticketNumber } },
);

/** Troca o estado só se ele ainda for o esperado, para dois moderadores não decidirem juntos. */
const moveAppeal = (guildId, number, from, to, decidedByTag = null) => ModerationCase.findOneAndUpdate(
  { guildId, number, "appeal.status": from },
  { $set: { "appeal.status": to, "appeal.decidedByTag": decidedByTag } },
  { returnDocument: "after" },
).lean();

module.exports = {
  CASE_TYPES,
  claimAppeal,
  createCase,
  deleteCase,
  getCase,
  hasNewerActiveCase,
  listCases,
  moveAppeal,
  releaseAppeal,
  revokeCases,
  setAppealTicket,
};
