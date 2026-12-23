const HISTORY_DAYS = 90;
const MINUTE_MS = 60 * 1000;
const COMPONENTS = ["bot", "discord", "music", "database"];

const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const dayKey = (date) => [
  date.getFullYear(),
  String(date.getMonth() + 1).padStart(2, "0"),
  String(date.getDate()).padStart(2, "0"),
].join("-");
const toMinute = (date) => Math.floor(date.getTime() / MINUTE_MS);

/**
 * Soma um minuto para cada componente que esta no ar. Minutos sem registro contam como fora do ar,
 * porque com o processo desligado nada funciona. Se o banco cair, os minutos ficam na memoria ate ele voltar.
 */
function createStatusRecorder({ StatusHistory, check, now = () => new Date(), logger = console }) {
  const pending = new Map();
  let lastMinute = null;
  let saving = false;

  async function flush() {
    if (saving) return;
    saving = true;
    try {
      for (const [day, entry] of [...pending]) {
        pending.delete(day);
        const $inc = Object.fromEntries(Object.entries(entry.minutes).map(([name, value]) => [`minutes.${name}`, value]));
        try {
          await StatusHistory.updateOne(
            { day },
            { $setOnInsert: { date: entry.date, firstAt: entry.firstAt }, $inc },
            { upsert: true },
          );
        } catch (error) {
          const newer = pending.get(day);
          const minutes = Object.fromEntries(COMPONENTS.map((name) => [name, entry.minutes[name] + (newer?.minutes[name] || 0)]));
          pending.set(day, { ...entry, minutes });
          logger.error("[status] Falha ao gravar o historico:", error?.message || error);
          return;
        }
      }
    } finally {
      saving = false;
    }
  }

  return async function record() {
    const date = now();
    const minute = toMinute(date);
    if (minute === lastMinute) return;
    lastMinute = minute;

    const up = check();
    const day = dayKey(date);
    if (!pending.has(day)) {
      pending.set(day, { date: startOfDay(date), firstAt: date, minutes: Object.fromEntries(COMPONENTS.map((name) => [name, 0])) });
    }
    const { minutes } = pending.get(day);
    for (const name of COMPONENTS) if (up[name]) minutes[name] += 1;
    // Sem conexao, o mongoose seguraria a gravacao por 10 segundos antes de falhar.
    if (up.database) await flush();
  };
}

/** Transforma os documentos em 90 dias por componente. Dias anteriores ao primeiro registro ficam sem dados. */
function buildHistory(documents, now = new Date()) {
  const byDay = new Map(documents.map((document) => [document.day, document]));
  const firstDay = documents.map((document) => document.day).sort()[0];
  const today = startOfDay(now);
  const days = Array.from({ length: HISTORY_DAYS }, (_, index) => {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (HISTORY_DAYS - 1 - index));
    const day = dayKey(date);
    if (!firstDay || day < firstDay) return { day, expected: 0 };
    const start = day === firstDay ? new Date(byDay.get(day).firstAt) : date;
    const nextDay = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
    // O minuto atual ainda pode nao ter sido registrado.
    return { day, expected: Math.max(0, toMinute(nextDay < now ? nextDay : now) - toMinute(start)) };
  });

  return Object.fromEntries(COMPONENTS.map((name) => {
    let totalUp = 0;
    let totalExpected = 0;
    const history = days.map(({ day, expected }) => {
      if (!expected) return { day, percent: null, downMinutes: 0 };
      const up = Math.min(expected, byDay.get(day)?.minutes?.[name] || 0);
      totalUp += up;
      totalExpected += expected;
      return { day, percent: (up / expected) * 100, downMinutes: expected - up };
    });
    return [name, { percent: totalExpected ? (totalUp / totalExpected) * 100 : null, days: history }];
  }));
}

async function loadHistory(StatusHistory, now = new Date()) {
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (HISTORY_DAYS - 1));
  return buildHistory(await StatusHistory.find({ day: { $gte: dayKey(from) } }).lean(), now);
}

module.exports = { createStatusRecorder, buildHistory, loadHistory, COMPONENTS, HISTORY_DAYS };
