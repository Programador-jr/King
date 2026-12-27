const passport = require(`passport`);
const { isDeveloper } = require("../handlers/devUtils");

const hasManageGuildPermission = (permissionsValue) => {
  try {
    // O Discord não inclui as permissões implícitas, então um administrador pode vir sem Gerenciar servidor.
    const CAN_MANAGE = 0x28n; // Administrador ou Gerenciar servidor
    return (BigInt(permissionsValue || 0) & CAN_MANAGE) !== 0n;
  } catch {
    return false;
  }
};

const userCanManageGuild = (req, guildId) => {
  if (!req?.isAuthenticated?.() || !req?.user?.guilds || !Array.isArray(req.user.guilds)) return false;
  const userGuild = req.user.guilds.find((entry) => String(entry.id) === String(guildId));
  if (!userGuild) return false;
  return hasManageGuildPermission(userGuild.permissions_new);
};

const checkApiAuth = (req, res, next) => {
  if (req.isAuthenticated()) return next();
  const redirectTo = `/queue/${req.params.guildID}`;
  return res.status(401).json({
    ok: false,
    message: "Login necessario para usar os controles.",
    login: `/login?redirect=${encodeURIComponent(redirectTo)}`
  });
};

/** Exigem login e mandam o visitante para o Discord quando ele ainda nao entrou. */
function createAccessControl({ setOAuthCallbackInSession }) {
    const checkAuth = (req, res, next) => {
      if (req.isAuthenticated()) return next();
      req.session.backURL = req.originalUrl || req.url || "/dashboard";
      const callbackURL = setOAuthCallbackInSession(req);
      return passport.authenticate("discord", {
        prompt: "consent",
        callbackURL
      })(req, res, next);
    };
    const checkDevAuth = (req, res, next) => {
      if (!req.isAuthenticated()) {
        req.session.backURL = req.originalUrl || req.url || "/dev";
        const callbackURL = setOAuthCallbackInSession(req);
        return passport.authenticate("discord", {
          prompt: "consent",
          callbackURL
        })(req, res, next);
      }
      if (!req.user?.id || !isDeveloper(req.user.id)) {
        return res.redirect("/dashboard?error=" + encodeURIComponent("Acesso restrito aos desenvolvedores."));
      }
      return next();
    };

    return { checkAuth, checkDevAuth };
}

module.exports = { checkApiAuth, createAccessControl, userCanManageGuild };
