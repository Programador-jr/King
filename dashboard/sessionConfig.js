const crypto = require("node:crypto");

const SECRET_MIN_LENGTH = 32;
const SESSION_MAX_AGE_MS = 24 * 60 * 60 * 1000;

function isPlaceholderSecret(secret) {
  return /^(your|sua|replace|paste|cole|substitua|change[_ -]?me|example|placeholder)/i.test(secret);
}

function createDashboardSessionConfig({
  env = process.env,
  production = env.NODE_ENV === "production",
  secureCookie = production,
  trustProxy = false,
} = {}) {
  const configuredSecret = String(env.DASHBOARD_SESSION_SECRET || "").trim();

  if (configuredSecret && (configuredSecret.length < SECRET_MIN_LENGTH || isPlaceholderSecret(configuredSecret))) {
    throw new Error(
      `[dashboard] DASHBOARD_SESSION_SECRET must be a non-placeholder secret with at least ${SECRET_MIN_LENGTH} characters.`
    );
  }

  if (production && !configuredSecret) {
    throw new Error("[dashboard] DASHBOARD_SESSION_SECRET is required in production.");
  }

  const generatedSecret = !configuredSecret;
  const secret = configuredSecret || crypto.randomBytes(48).toString("hex");

  return {
    secret,
    generatedSecret,
    trustProxy: trustProxy ? 1 : false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: Boolean(secureCookie),
      maxAge: SESSION_MAX_AGE_MS,
    },
  };
}

const SESSION_COLLECTION = "dashboard_sessions";

/**
 * Store de sessoes persistente no MongoDB, reaproveitando a conexao do mongoose.
 * Sessoes sobrevivem a reinicios/deploys e funcionam com mais de uma instancia.
 * O TTL acompanha o maxAge do cookie e o indice TTL do Mongo remove as expiradas.
 */
function createDashboardSessionStore({
  mongoose = require("mongoose"),
  MongoStore = require("connect-mongo").MongoStore,
  maxAgeMs = SESSION_MAX_AGE_MS,
  collectionName = SESSION_COLLECTION,
} = {}) {
  const connection = mongoose.connection;
  return MongoStore.create({
    clientPromise: connection.asPromise().then((conn) => conn.getClient()),
    dbName: connection.name || undefined,
    collectionName,
    ttl: Math.max(60, Math.floor(maxAgeMs / 1000)),
    autoRemove: "native",
    touchAfter: 15 * 60,
  });
}

/**
 * Remove tokens OAuth do perfil antes de gravar na sessao: o dashboard nao usa
 * os tokens e eles nao devem ficar persistidos no banco.
 */
function toSessionUser(user) {
  if (!user || typeof user !== "object") return user;
  const { accessToken, refreshToken, ...safeUser } = user;
  return safeUser;
}

module.exports = {
  createDashboardSessionConfig,
  createDashboardSessionStore,
  toSessionUser,
  SECRET_MIN_LENGTH,
  SESSION_MAX_AGE_MS,
  SESSION_COLLECTION,
};
