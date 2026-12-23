const getRequestProtocol = (req) => {
  const forwardedProto = String(req?.headers?.["x-forwarded-proto"] || "").split(",")[0].trim();
  return forwardedProto || req.protocol || "http";
};

/** Escolhe o endereco de retorno do login, seguindo o endereco que o visitante usou quando ele e automatico. */
function createOAuthCallback({ resolvedCallback, followsRequestHost }) {
    const resolveCallbackForRequest = (req) => {
      if (!req) return resolvedCallback;
      if (!followsRequestHost) return resolvedCallback;
      const protocol = getRequestProtocol(req);
      const host = req.get("host");
      if (!host) return resolvedCallback;
      return `${protocol}://${host}/callback`;
    };

    const setOAuthCallbackInSession = (req) => {
      const callbackURL = resolveCallbackForRequest(req);
      if (req?.session) req.session.oauthCallback = callbackURL;
      return callbackURL;
    };

    const getOAuthCallbackFromSession = (req) => {
      const fromSession = String(req?.session?.oauthCallback || "").trim();
      if (fromSession) return fromSession;
      return resolveCallbackForRequest(req);
    };

    return { resolveCallbackForRequest, setOAuthCallbackInSession, getOAuthCallbackFromSession };
}

module.exports = { createOAuthCallback };
