/** Leitura de opcoes e mensagens de log sem segredos. */
module.exports = (Base) => class LavalinkLogging extends Base {
    parseBoolean(value, fallback = false) {
        if (typeof value === "boolean") return value;
        if (typeof value !== "string") return fallback;
        const normalized = value.trim().toLowerCase();
        if (["1", "true", "yes", "on"].includes(normalized)) return true;
        if (["0", "false", "no", "off"].includes(normalized)) return false;
        return fallback;
    }

    shortError(error) {
        if (!error) return "";
        let message = "";
        if (error instanceof Error) {
            message = error.message || error.name || "Error";
        } else if (typeof error === "object") {
            message = error.message || error.reason || error.code || "";
            if (!message) {
                try {
                    const seen = new WeakSet();
                    message = JSON.stringify(error, (key, value) => {
                        if (/token|password|authorization|secret|sessionid/i.test(key)) return "[redacted]";
                        if (value && typeof value === "object") {
                            if (seen.has(value)) return "[circular]";
                            seen.add(value);
                        }
                        return value;
                    });
                } catch {
                    message = Object.prototype.toString.call(error);
                }
            }
        } else {
            message = String(error);
        }
        return String(message || "").replace(/\s+/g, " ").trim().slice(0, 200);
    }

    shortPayload(payload) {
        if (!payload) return "";
        const code = payload?.code ?? payload?.op ?? null;
        const reason = payload?.reason || payload?.message || null;
        if (code !== null || reason) {
            return `code=${code ?? "?"} reason=${String(reason || "").replace(/\s+/g, " ").trim().slice(0, 120)}`;
        }
        return this.shortError(payload);
    }

    log(level, message, error) {
        const suffix = error ? ` ${this.shortError(error)}` : "";
        const line = `[Lavalink] ${message}${suffix}`.trim();
        if (level === "error") return console.error(line);
        if (level === "warn") return console.warn(line);
        return console.log(line);
    }
};
