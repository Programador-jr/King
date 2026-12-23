const express = require("express");
const url = require(`url`);
const passport = require(`passport`);

const isTransientOAuthProfileError = (err) => {
  const message = String(err?.message || "");
  const providerData = String(err?.oauthError?.data || "");
  const combined = `${message} ${providerData}`.toLowerCase();
  return combined.includes("failed to fetch the user profile")
    || combined.includes("upstream connect error")
    || combined.includes("disconnect/reset before headers")
    || combined.includes("reset reason: overflow")
    || combined.includes("econnreset")
    || combined.includes("etimedout")
    || combined.includes("socket hang up");
};

/** Login com o Discord e logout. */
module.exports = ({ setOAuthCallbackInSession, getOAuthCallbackFromSession }) => {
    const router = express.Router();

    //Login endpoint
    router.get(`/login`, (req, res, next) => {
        if (req.isAuthenticated()) {
          return res.redirect("/dashboard");
        }

        const redirectQuery = typeof req.query.redirect === "string" ? req.query.redirect.trim() : "";
        if (redirectQuery && redirectQuery.startsWith("/")) {
          req.session.backURL = redirectQuery;
        } else if (!req.session.backURL && req.headers.referer) {
          const parsed = url.parse(req.headers.referer);
          if (parsed.host === req.get("host") && parsed.path && parsed.path.startsWith("/")) {
            req.session.backURL = parsed.path;
          }
        }

        if (!req.session.backURL) {
          req.session.backURL = "/dashboard";
        }

        const callbackURL = setOAuthCallbackInSession(req);
        return passport.authenticate(`discord`, {
          prompt: "consent",
          callbackURL
        })(req, res, next);
      }
    );

    //Callback endpoint for the login data
    router.get(`/callback`, (req, res, next) => {
        const callbackURL = getOAuthCallbackFromSession(req);
        return passport.authenticate(`discord`, { callbackURL }, (err, user) => {
          if (err) {
            const oauthData = err?.oauthError?.data ? String(err.oauthError.data) : "";
            console.error(`[dashboard][oauth] Token exchange failed: ${err.message}`);
            if (oauthData) console.error(`[dashboard][oauth] Provider response: ${oauthData}`);
            console.error(`[dashboard][oauth] callbackURL used: ${callbackURL}`);

            const retryCount = Number(req?.session?.oauthRetryCount || 0);
            if (isTransientOAuthProfileError(err) && retryCount < 1) {
              console.warn("[dashboard][oauth] Transient profile fetch error detected, retrying login once.");
              if (req?.session) {
                req.session.oauthRetryCount = retryCount + 1;
                req.session.oauthCallback = callbackURL;
              }
              return res.redirect("/login?retry=1");
            }

            if (req?.session) req.session.oauthRetryCount = null;
            req.session.oauthCallback = null;
            return res.redirect("/?error=oauth_token");
          }

          if (!user) {
            if (req?.session) req.session.oauthRetryCount = null;
            req.session.oauthCallback = null;
            return res.redirect("/?error=oauth_user");
          }

          const backURL = typeof req.session.backURL === "string" && req.session.backURL.startsWith("/")
            ? req.session.backURL
            : "/dashboard";

          req.logIn(user, (loginErr) => {
            if (loginErr) {
              console.error("[dashboard][oauth] Session login failed:", loginErr.message);
              if (req?.session) req.session.oauthRetryCount = null;
              req.session.oauthCallback = null;
              return res.redirect("/?error=oauth_login");
            }
            req.session.backURL = backURL;
            return req.session.save((saveErr) => {
              if (saveErr) {
                console.error("[dashboard][oauth] Session save failed:", saveErr.message);
                return res.redirect("/?error=oauth_session");
              }
              return next();
            });
          });
        })(req, res, next);
    }, async (req, res) => {
        let banned = false // req.user.id
        if(banned) {
                req.session.destroy(() => {
                res.json({ login: false, message: `VocÃª foi bloqueado no painel.`, logout: true })
                req.logout();
            });
        } else {
            const backURL = typeof req.session.backURL === "string" && req.session.backURL.startsWith("/")
              ? req.session.backURL
              : "/dashboard";
            req.session.backURL = null;
            req.session.oauthCallback = null;
            req.session.oauthRetryCount = null;
            res.redirect(backURL);
        }
    });

    //Logout the user and move him back to the main page
    // Somente POST, para que um link ou imagem em outro site nao consiga encerrar a sessao.
    router.post(`/logout`, function (req, res) {
      req.logout((err) => {
        if (err) return res.status(500).send("Não foi possível encerrar a sessão.");
        if (!req.session) {
          res.clearCookie("connect.sid");
          return res.redirect("/");
        }
        req.session.destroy((err) => {
          if (err) return res.status(500).send("Não foi possível encerrar a sessão.");
          res.clearCookie("connect.sid");
          return res.redirect("/");
        });
      });
    });

    return router;
};
