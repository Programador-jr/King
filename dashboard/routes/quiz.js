const express = require("express");
const { ipKeyGenerator, rateLimit } = require("express-rate-limit");
const economy = require("../../botconfig/economy.json");
const { getSongs, themes } = require("../../handlers/guessSong");
const { getBotBan } = require("../../handlers/devUtils");
const { getBotData } = require("../viewData");
const { CLIPS, MODES, POINTS, QuizError, TOTALS, createSongQuiz } = require("../songQuiz");

/** Quiz do site. Visitantes jogam a música do dia; pontos, treino e ranking exigem login. */
module.exports = ({ client, websiteInfo, checkApiAuth, resolveCallbackForRequest, quiz = createSongQuiz({ client }) }) => {
  const router = express.Router();
  const themeList = Object.entries(themes).map(([id, { label }]) => ({ id, label }));
  const songNames = [...new Set(getSongs().map(({ title, artist }) => `${title} | ${artist}`))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const getUserId = (req) => (req.isAuthenticated() ? req.user.id : null);

  router.get("/quiz", (req, res) => res.render("quiz", {
    req, user: req.user || null, bot: getBotData(client), websiteInfo, callback: resolveCallbackForRequest(req),
    clips: CLIPS, points: POINTS, modes: MODES, totals: TOTALS, themes: themeList, songNames, rewards: economy.quiz,
  }));

  const createLimit = (limit) => rateLimit({
    windowMs: 60 * 1000,
    limit,
    keyGenerator: (req) => getUserId(req) || ipKeyGenerator(req.ip),
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => res.status(429).json({ ok: false, message: "Muitos pedidos seguidos. Espere um minuto." }),
  });
  const playLimit = createLimit(60);
  const clipLimit = createLimit(60);

  const fail = (res, error) => {
    if (error instanceof QuizError) return res.status(400).json({ ok: false, message: error.message });
    console.error("[Quiz] Falha:", error?.message || error);
    return res.status(500).json({ ok: false, message: "Não consegui concluir agora. Tente de novo em instantes." });
  };
  const api = (handler) => async (req, res) => {
    try {
      return res.set("cache-control", "no-store").json({ ok: true, ...await handler(req) });
    } catch (error) {
      return fail(res, error);
    }
  };
  const clip = (handler) => async (req, res) => {
    try {
      return res.set("cache-control", "no-store").type("audio/mpeg").send(await handler(req));
    } catch (error) {
      return fail(res, error);
    }
  };
  const denyBanned = async (req, res, next) => {
    const ban = await getBotBan(req.user.id).catch(() => null);
    return ban ? res.status(403).json({ ok: false, message: "Você está impedido de usar o King." }) : next();
  };
  const text = (value) => (typeof value === "string" ? value : "");
  const readAttempt = (source) => {
    const attempt = Number(source?.attempt);
    if (!Number.isInteger(attempt) || attempt < 0 || attempt >= CLIPS.length) throw new QuizError("Tentativa inválida. Atualize a página.");
    return attempt;
  };
  const readGuess = (source) => ({ attempt: readAttempt(source), guess: text(source?.guess) });

  router.get("/api/quiz/daily", playLimit, api((req) => quiz.getDaily(getUserId(req))));
  router.get("/api/quiz/daily/clip", clipLimit, clip((req) => quiz.getDailyClip(getUserId(req), { day: text(req.query.day), attempt: readAttempt(req.query) })));
  // GET porque visitantes não têm sessão nem token CSRF, e nada é gravado.
  router.get("/api/quiz/daily/check", playLimit, api((req) => quiz.guessAsGuest({ day: text(req.query.day), ...readGuess(req.query) })));
  router.post("/api/quiz/daily", checkApiAuth, denyBanned, playLimit, api((req) => quiz.guessDaily(req.user.id, { day: text(req.body?.day), ...readGuess(req.body) })));

  router.post("/api/quiz/practice", checkApiAuth, denyBanned, playLimit, api((req) => quiz.startPractice(req.user.id, {
    theme: text(req.body?.theme), mode: text(req.body?.mode), total: Number(req.body?.total),
  })));
  router.post("/api/quiz/practice/guess", checkApiAuth, denyBanned, playLimit, api((req) => quiz.guessPractice(req.user.id, {
    id: text(req.body?.id), number: Number(req.body?.number), ...readGuess(req.body),
  })));
  router.post("/api/quiz/practice/next", checkApiAuth, denyBanned, playLimit, api((req) => quiz.nextPractice(req.user.id, {
    id: text(req.body?.id), number: Number(req.body?.number),
  })));
  router.get("/api/quiz/practice/clip", checkApiAuth, clipLimit, clip((req) => quiz.getPracticeClip(req.user.id, { id: text(req.query.id), attempt: readAttempt(req.query) })));
  router.get("/api/quiz/ranking", checkApiAuth, playLimit, api((req) => quiz.getRanking(req.user.id)));

  return router;
};
