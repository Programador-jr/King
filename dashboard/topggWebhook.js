const crypto = require("node:crypto");

// A documentacao do Top.gg recomenda recusar assinaturas com mais de 5 minutos.
const SIGNATURE_MAX_AGE_SECONDS = 300;
const DISCORD_ID = /^\d{17,20}$/;

function safeEqual(received, expected) {
  const receivedBuffer = Buffer.from(String(received));
  const expectedBuffer = Buffer.from(String(expected));
  return receivedBuffer.length === expectedBuffer.length && crypto.timingSafeEqual(receivedBuffer, expectedBuffer);
}

function hasValidSignature(rawBody, header, secret, nowMs) {
  const parts = Object.fromEntries(header.split(",").map((part) => part.trim().split("=", 2)));
  if (!/^\d+$/.test(parts.t || "") || !parts.v1) return false;
  if (Math.abs(nowMs / 1000 - Number(parts.t)) > SIGNATURE_MAX_AGE_SECONDS) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${parts.t}.`).update(rawBody).digest("hex");
  return safeEqual(parts.v1, expected);
}

/** v1 assina o corpo em x-topgg-signature; a v0 (legado) envia o proprio segredo em Authorization. */
function isAuthentic(req, rawBody, secret, nowMs) {
  const signature = req.get("x-topgg-signature");
  if (signature) return hasValidSignature(rawBody, signature, secret, nowMs);
  return safeEqual(req.get("authorization") || "", secret);
}

/** Converte os formatos v1 e v0 em um unico objeto. Eventos que nao sao votos viram { type: "ignored" }. */
function parseVote(payload) {
  if (payload?.type === "webhook.test" || payload?.type === "test") return { type: "test" };
  if (payload?.type === "vote.create") {
    const { id, weight, created_at: createdAt, project, user } = payload.data || {};
    const votedAt = new Date(createdAt);
    return {
      type: "vote",
      voteId: id ? String(id) : null,
      userId: String(user?.platform_id || ""),
      botId: String(project?.platform_id || ""),
      isWeekend: Number(weight) > 1,
      votedAt: Number.isNaN(votedAt.getTime()) ? new Date() : votedAt,
    };
  }
  if (payload?.type === "upvote") {
    return {
      type: "vote",
      voteId: null,
      userId: String(payload.user || ""),
      botId: String(payload.bot || ""),
      isWeekend: payload.isWeekend === true,
      votedAt: new Date(),
    };
  }
  return { type: "ignored" };
}

/**
 * Recebe os votos do Top.gg. Espera o corpo bruto (Buffer) em req.body.
 * O Top.gg reenvia quando nao recebe 2xx em 5 segundos, entao a resposta sai assim que o voto
 * e gravado (saveVote) e o que for demorado, como log e DM, fica para o afterVote.
 */
function createTopggWebhook({ secret, saveVote, afterVote, now = Date.now, logger = console }) {
  if (!secret) throw new Error("[TopGG] O segredo do webhook e obrigatorio.");

  return async function topggWebhook(req, res) {
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!isAuthentic(req, rawBody, secret, now())) {
      // Sem este aviso, um segredo errado faz os votos sumirem sem deixar rastro.
      const format = req.get("x-topgg-signature") ? "assinatura v1" : req.get("authorization") ? "Authorization v0" : "sem credencial";
      logger.error(`[TopGG] Webhook recusado (${format}): confira o TOPGG_WEBHOOK_AUTH.`);
      return res.status(401).json({ ok: false, error: "invalid_signature" });
    }

    let vote;
    try {
      vote = parseVote(JSON.parse(rawBody.toString("utf8")));
    } catch {
      return res.status(400).json({ ok: false, error: "invalid_request_body" });
    }

    if (vote.type !== "vote") {
      if (vote.type === "test") logger.log("[TopGG] Teste de webhook recebido!");
      return res.status(204).end();
    }
    if (!DISCORD_ID.test(vote.userId)) {
      logger.error("[TopGG] Voto recebido sem um ID do Discord valido.");
      return res.status(400).json({ ok: false, error: "invalid_vote" });
    }

    let result;
    try {
      result = await saveVote(vote);
    } catch (error) {
      // 5xx faz o Top.gg tentar de novo.
      logger.error("[TopGG] Erro ao gravar voto:", error?.message || error);
      return res.status(500).json({ ok: false, error: "vote_not_saved" });
    }
    res.status(204).end();

    try {
      await afterVote?.(result);
    } catch (error) {
      logger.error("[TopGG] Erro ao avisar sobre o voto:", error?.message || error);
    }
  };
}

module.exports = { createTopggWebhook, parseVote, SIGNATURE_MAX_AGE_SECONDS };
