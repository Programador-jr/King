const express = require("express");
const path = require(`path`);
const passport = require(`passport`);
const Strategy = require(`passport-discord`).Strategy;
const { isDeveloper } = require("../handlers/devUtils");
const DashboardAudit = require("../databases/dashboardAudit");
const {
  getDashboardPort,
  getDashboardBaseUrl,
  getDashboardCallbackUrl,
  getDashboardAddresses,
  isDashboardCallbackAuto,
} = require("../handlers/dashboardConfig");
const { createDashboardAudit, presentAuditEntries } = require("./auditLog");
const { createDashboardRequestSecurity } = require("./requestSecurity");
const { createDashboardSessionConfig, createDashboardSessionStore, toSessionUser } = require("./sessionConfig");
const { checkApiAuth, createAccessControl } = require("./accessControl");
const { createOAuthCallback } = require("./oauthCallback");
const createAssetUrl = require("./assetVersion");

const ROUTES = ["auth", "public", "dev", "guilds", "music", "player", "quiz", "tickets", "ticketPanels", "automod", "shop", "profile", "topgg"];

/**
 *  STARTING THE WEBSITE
 * @param {*} client THE DISCORD BOT CLIENT
 */
module.exports = client => {
    //Start teh website
    console.log("Loading DashBoard settings")
    const settings = require("./settings.json");
    const dashboardClientId = process.env.DASHBOARD_CLIENT_ID || settings?.config?.clientID || "";
    const dashboardClientSecret = process.env.DASHBOARD_CLIENT_SECRET || settings?.config?.secret || "";
    if (!dashboardClientId || !dashboardClientSecret) {
      console.log("[dashboard] Desativado: DASHBOARD_CLIENT_ID/DASHBOARD_CLIENT_SECRET ausentes no .env (ou dashboard/settings.json).");
      return;
    }

    const production = process.env.NODE_ENV === "production";
    const sessionConfig = createDashboardSessionConfig({
      env: process.env,
      production,
      secureCookie: production,
      trustProxy: process.env.DASHBOARD_TRUST_PROXY === "1",
    });

    const httpPort = getDashboardPort(settings);
    const resolvedDomain = getDashboardBaseUrl(settings) || `http://127.0.0.1:${httpPort}`;
    const resolvedCallback = getDashboardCallbackUrl(settings) || `${resolvedDomain}/callback`;
    const followsRequestHost = isDashboardCallbackAuto(settings) || /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?(\/|$)/i.test(resolvedCallback);
    console.log(`[dashboard] OAuth callback URL: ${resolvedCallback}`);

    const oauthCallback = createOAuthCallback({ resolvedCallback, followsRequestHost });

    const websiteInfo = {
      ...settings.website,
      domain: resolvedDomain,
    };
    // We instantiate express app and the session store.
    const app = express();
    const dashboardSecurity = createDashboardRequestSecurity({
      production,
      allowedOrigins: [resolvedDomain, resolvedCallback],
    });
    const session = require(`express-session`);

    /**
     * @INFO - Initial the Discord Login Setup!
     */
    passport.serializeUser((user, done) => done(null, toSessionUser(user)));
    passport.deserializeUser((obj, done) => done(null, obj));
    passport.use(new Strategy({
      clientID: dashboardClientId,
      clientSecret: dashboardClientSecret,
      callbackURL: resolvedCallback,
      scope: [`identify`, `guilds`, `guilds.join`]
    },
    (accessToken, refreshToken, profile, done) => {
      process.nextTick(() => done(null, profile));
    }));

    /**
     * @INFO - ADD A SESSION SAVER
     */
    if (sessionConfig.trustProxy) app.set("trust proxy", sessionConfig.trustProxy);
    app.use(dashboardSecurity.securityHeaders);
    app.use(session({
        store: createDashboardSessionStore({ maxAgeMs: sessionConfig.cookie.maxAge }),
        secret: sessionConfig.secret,
        resave: false,
        saveUninitialized: false,
        cookie: {
          ...sessionConfig.cookie,
          httpOnly: true,
          sameSite: "lax",
        },
    }));

    // initialize passport middleware.
    app.use(passport.initialize());
    app.use(passport.session());

    app.set('view engine', 'ejs');
    app.set('views', path.join(__dirname, './views'))
    // Usada nas views para o navegador nao segurar CSS e JS antigos depois de um deploy.
    app.locals.asset = createAssetUrl(path.join(__dirname, "public"));

    // A ordem importa: limite antes de ler o corpo, e CSRF depois (o token dos formularios vem no corpo).
    app.use(dashboardSecurity.requestRateLimit);
    app.use(dashboardSecurity.jsonParser);
    app.use(dashboardSecurity.urlencodedParser);
    app.use(dashboardSecurity.sameOriginProtection);
    app.use(dashboardSecurity.csrfProtection);
    app.use((req, res, next) => {
      const isLoggedIn = Boolean(req?.isAuthenticated?.() && req?.user?.id);
      res.locals.isDevUser = isLoggedIn && isDeveloper(req.user.id);
      // So para quem esta logado: gerar o token grava a sessao, e visitantes nao precisam de uma no banco.
      if (isLoggedIn && req.method === "GET") {
        res.locals.csrfToken = dashboardSecurity.generateCsrfToken(req);
      }
      next();
    });

    app.use(createDashboardAudit({
      getSettings: (guildId) => client.settings.get(guildId),
      save: (entry) => DashboardAudit.create(entry),
    }));

    const getAuditEntries = async (filter, limit) => {
      try {
        const entries = await DashboardAudit.find(filter).sort({ createdAt: -1 }).limit(limit).lean();
        return presentAuditEntries(entries, (guildId) => client.guilds.cache.get(guildId));
      } catch (error) {
        console.error("[dashboard][auditoria] Falha ao listar:", error?.message || error);
        return [];
      }
    };

    // Serve only files from dashboard/public, with both legacy and /public URLs.
    require("./staticAssets")(app, express, __dirname);

    const context = {
      client,
      websiteInfo,
      dashboardSecurity,
      getAuditEntries,
      checkApiAuth,
      ...createAccessControl(oauthCallback),
      ...oauthCallback,
    };
    for (const name of ROUTES) app.use(require(`./routes/${name}`)(context));

    // Precisa ficar depois de todas as rotas.
    app.use(dashboardSecurity.errorHandler);

    /**
     * @START THE WEBSITE
     */
    //START THE WEBSITE ON THE DEFAULT PORT (80)
    const http = require(`http`).createServer(app);
    http.listen(httpPort, () => {
        console.log("[dashboard] Painel no ar. Acesse em:");
        for (const { label, address } of getDashboardAddresses(settings)) {
          console.log(`[dashboard]   ${label}: ${address}`);
        }
    });
    return http;
};
