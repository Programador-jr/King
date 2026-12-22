const { EventEmitter } = require("node:events");
const fs = require("node:fs");
const path = require("node:path");
const { LavalinkManager } = require("lavalink-client");
let youtubeiClientPromise = null;
const getYoutubeiClient = () => {
    if (!youtubeiClientPromise) {
        youtubeiClientPromise = (async () => {
            const { Innertube } = require("youtubei.js");
            return Innertube.create({ retrieve_player: false });
        })().catch((error) => {
            youtubeiClientPromise = null;
            throw error;
        });
    }
    return youtubeiClientPromise;
};

const extractYoutubeVideoId = (identifier, uri) => {
    const id = String(identifier || "").trim();
    if (/^[\w-]{11}$/.test(id)) return id;
    try {
        const parsed = new URL(String(uri || ""));
        const host = parsed.hostname.replace(/^www\./, "").replace(/^m\./, "").replace(/^music\./, "");
        if (host === "youtu.be") return parsed.pathname.slice(1, 12) || null;
        if (host === "youtube.com") {
            const v = parsed.searchParams.get("v");
            if (v) return v;
            const match = parsed.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]{11})/);
            if (match) return match[1];
        }
    } catch {}
    return null;
};
const WebSocket = require("ws");

class LavalinkManagerWrapper extends EventEmitter {
    constructor(client) {
        super();
        this.client = client;
        this.manager = null;
        this.rawListener = null;
        this.autoplayState = new Map();
        this.filterState = new Map();
        this.lastTrackStartAt = new Map();
        this.lastTrackErrorAt = new Map();
        this.lastTrackStuckAt = new Map();
        this.lastSocketClosedAt = new Map();
        this.voiceStateCache = new Map();
        this.voiceServerCache = new Map();
        this.voiceRecovery = new Map();
        this.trackStatsCache = new Map();
        this.disabledNodes = new Map();
        this.connectionAttemptActive = false;
    }

    isNodeDisabled(nodeId) {
        const disabledUntil = this.disabledNodes.get(nodeId);
        if (!disabledUntil) return false;
        if (Date.now() > disabledUntil) {
            this.disabledNodes.delete(nodeId);
            return false;
        }
        return true;
    }

    disableNode(nodeId, durationMs = 300000) {
        const until = Date.now() + durationMs;
        this.disabledNodes.set(nodeId, until);
        this.log("warn", `Node ${nodeId} desabilitado por ${Math.round(durationMs / 1000)}s`);
    }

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

    normalizeStat(value) {
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : null;
    }

    extractStatsFromTrack(track) {
        const info = track?.info || {};
        const userData = track?.userData || {};
        const stats = userData?.stats || {};

        const views = this.normalizeStat(
            stats.views ?? userData.views ?? info.views ?? info.viewCount ?? info.view_count ?? info.viewcount,
        );
        const likes = this.normalizeStat(
            stats.likes ?? userData.likes ?? info.likes ?? info.likeCount ?? info.like_count ?? info.likecount,
        );
        const dislikes = this.normalizeStat(
            stats.dislikes ?? userData.dislikes ?? info.dislikes ?? info.dislikeCount ?? info.dislike_count ?? info.dislikecount,
        );

        return { views, likes, dislikes };
    }

    getTrackStatsKey(track) {
        const info = track?.info || {};
        return String(info.identifier || info.uri || info.url || "").trim();
    }

    isYouTubeTrack(track) {
        const info = track?.info || {};
        const source = String(info.sourceName || "").toLowerCase();
        const uri = String(info.uri || "").toLowerCase();
        if (source.includes("youtube") || source === "yt" || source === "ytsearch" || source === "ytmsearch") {
            return true;
        }
        return uri.includes("youtube.com") || uri.includes("youtu.be");
    }

    async fetchYouTubeStats(track) {
        const info = track?.info || {};
        const identifier = String(info.identifier || "").trim();
        const uri = String(info.uri || "").trim();
        const videoId = extractYoutubeVideoId(identifier, uri);
        if (!videoId) return null;

        try {
            const yt = await getYoutubeiClient();
            const result = await yt.getBasicInfo(videoId);
            const details = result?.basic_info || {};
            const views = this.normalizeStat(details.view_count);
            const likes = this.normalizeStat(details.like_count);
            // O YouTube nao expoe mais dislikes publicamente.
            const dislikes = null;
            if (views === null && likes === null) return null;
            return { views, likes, dislikes };
        } catch {
            return null;
        }
    }

    async ensureTrackStats(track) {
        if (!track) return null;
        const existing = this.extractStatsFromTrack(track);
        if (existing.views !== null || existing.likes !== null || existing.dislikes !== null) {
            return existing;
        }

        const cacheKey = this.getTrackStatsKey(track);
        if (cacheKey && this.trackStatsCache.has(cacheKey)) {
            const cached = this.trackStatsCache.get(cacheKey);
            track.userData = { ...(track.userData || {}), stats: cached };
            return cached;
        }

        if (!this.isYouTubeTrack(track)) return null;
        const fetched = await this.fetchYouTubeStats(track);
        if (!fetched) return null;

        if (cacheKey) this.trackStatsCache.set(cacheKey, fetched);
        track.userData = { ...(track.userData || {}), stats: fetched };
        return fetched;
    }

    async ensureSongStats(song) {
        if (!song) return null;
        const track = song.__track;
        if (!track) return null;
        const stats = await this.ensureTrackStats(track);
        if (!stats) return null;
        song.views = stats.views ?? song.views ?? 0;
        song.likes = stats.likes ?? song.likes ?? 0;
        song.dislikes = stats.dislikes ?? song.dislikes ?? 0;
        return stats;
    }

    normalizeApiVersion(value, fallback = "v4") {
        const raw = String(value || "").trim().toLowerCase();
        if (raw === "v3" || raw === "3") return "v3";
        if (raw === "v4" || raw === "4") return "v4";
        return fallback;
    }

    getNodeOptions() {
        const rawHost = String(process.env.LAVALINK_HOST || "localhost").trim();
        const host = this.resolveHost(rawHost);
        const rawPort = process.env.LAVALINK_PORT || "2333";
        const port = Number.parseInt(rawPort, 10);
        const secureDefault = port === 443 || /^https:\/\//i.test(rawHost);
        const secure = this.parseBoolean(process.env.LAVALINK_SECURE, secureDefault);
        const authorization = String(process.env.LAVALINK_PASSWORD || "").trim();

        if (!host || !/^\d+$/.test(String(rawPort)) || !Number.isInteger(port) || port < 1 || port > 65535 || !authorization) {
            throw new Error("LAVALINK_HOST, LAVALINK_PORT e LAVALINK_PASSWORD devem estar configurados corretamente no .env");
        }

        return {
            id: "main-node",
            host,
            port,
            secure,
            authorization,
            apiVersion: "v4",
        };
    }

    resolveHost(rawHost) {
        const cleaned = String(rawHost || "").trim();
        if (!cleaned) return "";
        const hostWithoutProtocol = cleaned.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
        return hostWithoutProtocol.split("/")[0];
    }

    loadNodesFromConfig() {
        // Explicit node credentials take precedence over the legacy JSON node list.
        const hasExplicitNodeEnv = Boolean(
            String(process.env.LAVALINK_HOST || "").trim()
            && String(process.env.LAVALINK_PASSWORD || "").trim()
        );
        const localMode = this.parseBoolean(process.env.LAVALINK_LOCAL, false) || hasExplicitNodeEnv;
        if (localMode) {
            const host = this.resolveHost(process.env.LAVALINK_HOST || "127.0.0.1");
            const rawPort = process.env.LAVALINK_PORT || "2333";
            const port = Number.parseInt(rawPort, 10);
            const authorization = String(process.env.LAVALINK_PASSWORD || "").trim();
            const secure = this.parseBoolean(process.env.LAVALINK_SECURE, false);

            if (!host || !/^\d+$/.test(String(rawPort)) || !Number.isInteger(port) || port < 1 || port > 65535 || !authorization) {
                throw new Error("Modo Lavalink local ativo, mas LAVALINK_HOST/PORT/PASSWORD estão inválidos.");
            }

            return [{
                id: "king-lavalink-local",
                host,
                port,
                secure,
                authorization,
                apiVersion: "v4",
            }];
        }

        const configPath = path.join(__dirname, "..", "botconfig", "lavalink.json");
        if (!fs.existsSync(configPath)) return [];

        let raw;
        try {
            raw = fs.readFileSync(configPath, "utf8");
        } catch (error) {
            this.log("warn", "Falha ao ler lavalink.json.", error);
            return [];
        }

        let parsed;
        try {
            parsed = JSON.parse(raw);
        } catch (error) {
            this.log("warn", "lavalink.json invalido.", error);
            return [];
        }

        const entries = Array.isArray(parsed) ? parsed : Object.values(parsed || {});
        const nodes = [];

        for (let index = 0; index < entries.length; index += 1) {
            const entry = entries[index] || {};
            const rawHost = entry.host || entry.hostname || entry.url || "";
            const host = this.resolveHost(rawHost);
            const port = Number.parseInt(entry.port, 10);
            const authorization = String(entry.password || entry.authorization || "").trim();
            const nodeId = String(entry.id || entry.name || `node-${index + 1}`);

            if (!host || !Number.isFinite(port) || !authorization) {
                this.log("warn", `Node ignorado (config incompleta) na posicao ${index + 1}.`);
                continue;
            }

            if (this.isNodeDisabled(nodeId)) {
                continue;
            }

            const secureDefault = port === 443 || /^https:\/\//i.test(String(rawHost || "").trim());
            const secure = typeof entry.secure !== "undefined"
                ? this.parseBoolean(entry.secure, secureDefault)
                : secureDefault;
            const apiVersion = this.normalizeApiVersion(entry.version || entry.apiVersion, "v4");

            nodes.push({
                id: nodeId,
                host,
                port,
                secure,
                authorization,
                apiVersion,
            });
        }

        return nodes;
    }

    getNodeOptionsList() {
        const fromConfig = this.loadNodesFromConfig();
        if (fromConfig.length) return fromConfig;
        return [this.getNodeOptions()];
    }

    async testNode(node) {
        const timeoutMs = 5000;
        const testQuery = "test";
        
        if (!node?.rest?.resolve) {
            return false;
        }
        
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                reject(new Error("Node test timeout"));
            }, timeoutMs);

            node.rest.resolve(testQuery, "ytsearch").then((result) => {
                clearTimeout(timer);
                if (result?.tracks !== undefined) {
                    resolve(true);
                } else {
                    reject(new Error("Invalid response"));
                }
            }).catch((err) => {
                clearTimeout(timer);
                reject(err);
            });
        });
    }

    async findWorkingNode(timeoutMs = 15000) {
        const nodes = [...(this.manager?.nodeManager?.nodes?.values() || [])];
        
        for (const node of nodes) {
            if (node?.connected && !this.isNodeDisabled(node.id || node.options?.id)) {
                try {
                    await this.testNode(node);
                    this.log("info", `Node ${node.id || node.options?.id} esta funcional.`);
                    return node;
                } catch (e) {
                    this.log("warn", `Node ${node.id || node.options?.id} falhou no teste: ${this.shortError(e)}`);
                    this.disableNode(node.id || node.options?.id, 60000);
                }
            }
        }

        this.log("warn", "Nenhum node conectado funcional. Tentando reconectar...");
        
        try {
            await this.reconnectManager();
            const newNodes = [...(this.manager?.nodeManager?.nodes?.values() || [])];
            for (const node of newNodes) {
                if (node?.connected) {
                    try {
                        await this.testNode(node);
                        this.log("info", `Node ${node.id} conectado e funcional apos reconexao.`);
                        return node;
                    } catch (e) {
                        this.disableNode(node.id, 60000);
                    }
                }
            }
        } catch (e) {
            this.log("error", `Falha ao reconectar manager: ${this.shortError(e)}`);
        }

        throw new Error("Nenhum node Lavalink funcional encontrado.");
    }

    async reconnectManager() {
        this.log("info", "Reconectando Lavalink Manager...");
        
        if (this.manager) {
            try {
                await this.manager?.nodeManager?.disconnectAll?.(true, true);
            } catch { }
            try {
                this.manager?.removeAllListeners?.();
            } catch { }
            this.manager = null;
        }
        
        this.voiceStateCache.clear();
        this.voiceServerCache.clear();
        this.autoplayState.clear();
        
        // Use the same node-selection logic as the initial connection. This prevents
        // reconnects from reverting to botconfig/lavalink.json when env config is active.
        const nodeOptionsList = this.getNodeOptionsList();
        const debugEnabled = this.parseBoolean(process.env.LAVALINK_DEBUG, false);
        this.connectionAttemptActive = true;
        
        if (!this.rawListener) {
            this.rawListener = async (packet) => {
                if (!this.manager) return;
                this.cacheVoicePacket(packet);
                try {
                    await this.manager.sendRawData(packet);
                    if (packet?.t === "VOICE_STATE_UPDATE" || packet?.t === "VOICE_SERVER_UPDATE") {
                        const guildId = packet?.d?.guild_id;
                        if (guildId) {
                            await this.syncCachedVoiceToPlayer(guildId);
                        }
                    }
                } catch (error) {
                    this.log("warn", "Falha ao enviar pacote raw.", error);
                }
            };
            this.client.on("raw", this.rawListener);
        }
        
        for (const nodeOptions of nodeOptionsList) {
            try {
                this.manager = new LavalinkManager({
                    nodes: [nodeOptions],
                    sendToShard: (guildId, payload) => {
                        const guild = this.client.guilds.cache.get(guildId);
                        if (guild?.shard) {
                            guild.shard.send(payload);
                        }
                    },
                    client: {
                        id: this.client.user.id,
                        username: this.client.user.username,
                    },
                    autoSkip: true,
                    playerOptions: {
                        defaultSearchPlatform: "ytsearch",
                        onEmptyQueue: {
                            destroyAfterMs: 120000,
                        },
                    },
                    advancedOptions: {
                        enableDebugEvents: debugEnabled,
                        debugOptions: {
                            noAudio: debugEnabled,
                        },
                    },
                });
                
                this.applyApiVersionCompatibility();
                this.attachEvents();
                
                await this.manager.init({
                    id: this.client.user.id,
                    username: this.client.user.username,
                });
                
                await this.waitForUsableNode(10000, true);
                this.connectionAttemptActive = false;
                this.log("info", `Reconectado com sucesso ao node ${nodeOptions.id}`);
                return true;
            } catch (e) {
                this.log("warn", `Falha ao reconectar no node ${nodeOptions.id}: ${this.shortError(e)}`);
                this.disableNode(nodeOptions.id, 120000);
            }
        }
        
        this.connectionAttemptActive = false;
        throw new Error("Nao foi possivel reconectar a nenhum node.");
    }

    async ensureWorkingNode() {
        if (!this.manager?.nodeManager?.nodes?.size) {
            await this.connect();
        }

        const currentNode = [...(this.manager?.nodeManager?.nodes?.values() || [])][0];
        if (currentNode?.connected && !this.isNodeDisabled(currentNode.id || currentNode.options?.id)) {
            try {
                await this.testNode(currentNode);
                return currentNode;
            } catch (e) {
                this.log("warn", `Node atual nao esta funcional, buscando novo...`);
            }
        }

        return await this.findWorkingNode();
    }

    applyApiVersionCompatibility() {
        if (!this.manager) return;
        let patched = false;

        for (const node of this.manager.nodeManager.nodes.values()) {
            const apiVersion = this.normalizeApiVersion(node?.options?.apiVersion, "v4");
            if (apiVersion !== "v3") continue;
            node.version = "v3";
            patched = true;

            if (node.__v3WebsocketPatched) continue;
            node.__v3WebsocketPatched = true;

            node.connect = function patchedConnectForV3(sessionId) {
                if (this.connected) return;

                const headers = {
                    Authorization: this.options.authorization,
                    "User-Id": this._LManager.options.client.id,
                    "Client-Name": String(this._LManager.options.client.username || "Lavalink-Client").replace(/[^\x20-\x7E]/g, ""),
                };

                if (typeof this.options.sessionId === "string" || typeof sessionId === "string") {
                    headers["Session-Id"] = this.options.sessionId || sessionId;
                    this.sessionId = this.options.sessionId || sessionId;
                }

                this.socket = new WebSocket(
                    `ws${this.options.secure ? "s" : ""}://${this.options.host}:${this.options.port}/v3/websocket`,
                    { headers },
                );

                this.socket.on("open", this.open.bind(this));
                this.socket.on("close", (code, reason) => this.close(code, reason?.toString()));
                this.socket.on("message", this.message.bind(this));
                this.socket.on("error", this.error.bind(this));
            };
        }

        if (patched) {
            this.log("info", "Compatibilidade v3 ativada.");
        }
    }

    attachEvents() {
        this.manager.nodeManager.on("connect", (node) => {
            this.log("info", `Node conectado: ${node.id}`);
            this.emit("nodeConnect", node);
        });

        this.manager.nodeManager.on("disconnect", async (node, reason) => {
            const detail = this.shortPayload(reason);
            const nodeId = node?.id || "unknown";
            this.log("warn", `Node desconectado: ${nodeId}${detail ? ` (${detail})` : ""}`);
            this.emit("nodeDisconnect", node, reason);
            if (this.connectionAttemptActive) return;
            
            if (reason?.code === 1006 || reason?.code === 1000) {
                this.disableNode(nodeId, 60000);
                this.log("warn", `Node ${nodeId} caiu unexpectedly. Desabilitado por 60s e tentando failover...`);
                try {
                    await this.findWorkingNode();
                } catch (e) {
                    this.log("error", `Falha no failover de nodes: ${this.shortError(e)}`);
                }
            }
        });

        this.manager.on("error", (error) => {
            this.log("error", "Erro emitido pelo Lavalink Manager.", error);
        });

        this.manager.nodeManager.on("error", async (node, error) => {
            const errorStr = this.shortError(error);
            const nodeId = node?.id || "unknown";
            if (this.connectionAttemptActive) {
                this.log("warn", `Erro no node ${nodeId} durante tentativa de conexão: ${errorStr}`);
                return;
            }
            if (errorStr.includes("WebSocket") || errorStr.includes("ECONNREFUSED") || errorStr.includes("ETIMEDOUT")) {
                this.disableNode(nodeId, 60000);
                this.log("warn", `Node ${nodeId} com erro de conexao: ${errorStr}. Desabilitado por 60s.`);
                try {
                    await this.findWorkingNode();
                } catch (e) {
                    this.log("error", `Falha no failover apos erro: ${this.shortError(e)}`);
                }
                return;
            }
            this.log("error", `Node error: ${nodeId}`, error);
            this.emit("nodeError", node, error);
        });

        this.manager.nodeManager.on("exception", async (node, exception) => {
            const nodeId = node?.id || "unknown";
            this.log("error", `Node exception: ${nodeId}`, exception);
            this.emit("nodeException", node, exception);
            if (this.connectionAttemptActive) return;
            
            const errorStr = this.shortError(exception);
            if (errorStr.includes("sourceManagers") || errorStr.includes("no sources")) {
                this.disableNode(nodeId, 300000);
                this.log("warn", `Node ${nodeId} sem sources. Desabilitado por 5min e tentando failover...`);
                try {
                    await this.findWorkingNode();
                } catch (e) {
                    this.log("error", `Falha no failover: ${this.shortError(e)}`);
                }
            }
        });

        this.manager.on("trackStart", (player, track, payload) => {
            this.lastTrackStartAt.set(player.guildId, Date.now());
            this.ensureTrackStats(track).catch(() => {});
            this.emit("playSong", player, track, payload);
        });

        this.manager.on("trackEnd", (player, track, payload) => {
            this.emit("finishSong", player, track, payload);
        });

        this.manager.on("queueEnd", (player, track, payload) => {
            this.emit("finish", player, track, payload);
        });

        this.manager.on("playerDestroy", (player, reason) => {
            this.autoplayState.delete(player.guildId);
            this.filterState.delete(player.guildId);
            this.emit("empty", player, reason);
        });

        this.manager.on("trackError", (player, track, payload) => {
            const exception = payload?.exception || payload || new Error("Track error");
            this.lastTrackErrorAt.set(player.guildId, {
                at: Date.now(),
                payload,
            });
            this.emit("error", player.guildId, exception);
        });

        this.manager.on("trackStuck", (player, track, payload) => {
            this.lastTrackStuckAt.set(player.guildId, {
                at: Date.now(),
                payload,
            });
        });

        this.manager.on("playerSocketClosed", (player, payload) => {
            this.lastSocketClosedAt.set(player.guildId, {
                at: Date.now(),
                payload,
            });
            if (this.shouldRecoverSocketClose(payload) && player.queue?.current) {
                this.recoverAfterSocketClosed(player.guildId, payload).catch(() => {});
            }
        });
    }

    waitForUsableNode(timeoutMs = 15000, failFast = false) {
        if (this.manager?.useable) return Promise.resolve(true);

        return new Promise((resolve, reject) => {
            let settled = false;
            let lastError = null;

            const resolveOnce = (value) => {
                if (settled) return;
                settled = true;
                cleanup();
                resolve(value);
            };

            const rejectOnce = (error) => {
                if (settled) return;
                settled = true;
                cleanup();
                reject(error instanceof Error ? error : new Error(String(error)));
            };

            const timer = setTimeout(() => {
                if (lastError) {
                    rejectOnce(lastError);
                    return;
                }
                rejectOnce(new Error("Nenhum node Lavalink ficou utilizavel no tempo limite."));
            }, timeoutMs);

            const onConnect = () => {
                if (!this.manager?.useable) return;
                resolveOnce(true);
            };

            const onError = (_node, error) => {
                lastError = error instanceof Error ? error : new Error(String(error));
                if (failFast) {
                    rejectOnce(lastError);
                }
            };

            const cleanup = () => {
                clearTimeout(timer);
                this.manager?.nodeManager?.off("connect", onConnect);
                this.manager?.nodeManager?.off("error", onError);
            };

            this.manager.nodeManager.on("connect", onConnect);
            this.manager.nodeManager.on("error", onError);
        });
    }

    cacheVoicePacket(packet) {
        if (!packet || !packet.t || !packet.d) return;
        const data = packet.d;

        if (packet.t === "VOICE_STATE_UPDATE") {
            if (data.user_id !== this.client.user.id) return;
            if (!data.guild_id) return;
            if (!data.channel_id) {
                this.voiceStateCache.delete(data.guild_id);
                this.voiceServerCache.delete(data.guild_id);
                return;
            }
            this.voiceStateCache.set(data.guild_id, {
                sessionId: data.session_id,
                channelId: data.channel_id,
                guildId: data.guild_id,
                at: Date.now(),
            });
            return;
        }

        if (packet.t === "VOICE_SERVER_UPDATE") {
            if (!data.guild_id) return;
            this.voiceServerCache.set(data.guild_id, {
                token: data.token,
                endpoint: data.endpoint,
                guildId: data.guild_id,
                at: Date.now(),
            });
        }
    }

    getVoiceSessionDiagnostics(guildId, minFreshAt = 0) {
        const player = this.getPlayer(guildId);
        const state = this.voiceStateCache.get(guildId);
        const server = this.voiceServerCache.get(guildId);
        const voice = player?.voice || {};
        const stateComplete = Boolean(state?.sessionId && state?.channelId);
        const serverComplete = Boolean(server?.token && server?.endpoint);
        const stateFresh = Boolean(state && (minFreshAt <= 0 || (state.at || 0) >= minFreshAt));
        const serverFresh = Boolean(server && (minFreshAt <= 0 || (server.at || 0) >= minFreshAt));
        const channelMatches = Boolean(
            state?.channelId &&
            (state.channelId === (player?.voiceChannelId || player?.options?.voiceChannelId))
        );

        // Report only presence/freshness flags; never log Discord voice credentials.
        return [
            `state=${stateComplete ? "complete" : "missing"}`,
            `server=${serverComplete ? "complete" : "missing"}`,
            `stateFresh=${stateFresh}`,
            `serverFresh=${serverFresh}`,
            `playerVoice=${Boolean(voice.sessionId && voice.token && voice.endpoint)}`,
            `channelMatch=${channelMatches}`,
        ].join(" ");
    }

    async syncCachedVoiceToPlayer(guildId, minFreshAt = 0) {
        const player = this.getPlayer(guildId);
        if (!player?.node?.sessionId) return false;

        const state = this.voiceStateCache.get(guildId);
        const server = this.voiceServerCache.get(guildId);
        if (!state || !server) return false;
        if (minFreshAt > 0 && ((state.at || 0) < minFreshAt || (server.at || 0) < minFreshAt)) return false;
        if (!state.sessionId || !state.channelId || !server.token || !server.endpoint) return false;

        const voiceData = {
            sessionId: state.sessionId,
            channelId: state.channelId,
            token: server.token,
            endpoint: server.endpoint,
        };

        try {
            await player.node.updatePlayer({
                guildId,
                playerOptions: {
                    voice: voiceData,
                },
            });
            player.voice = { ...player.voice, ...voiceData };
            return true;
        } catch {
            return false;
        }
    }

    async waitForVoiceSession(guildId, timeoutMs = 15000, minFreshAt = 0) {
        const isVoiceReady = () => {
            const player = this.getPlayer(guildId);
            if (!player) return false;
            const voice = player.voice || {};
            const baseReady = Boolean(
                voice.sessionId &&
                voice.token &&
                voice.endpoint &&
                (voice.channelId || player.voiceChannelId),
            );
            if (!baseReady) return false;
            if (minFreshAt <= 0) return true;

            const state = this.voiceStateCache.get(guildId);
            const server = this.voiceServerCache.get(guildId);
            if (!state || !server) return false;
            if ((state.at || 0) < minFreshAt || (server.at || 0) < minFreshAt) return false;
            if (state.sessionId && voice.sessionId && state.sessionId !== voice.sessionId) return false;
            return true;
        };

        if (isVoiceReady()) return true;

        const startedAt = Date.now();
        while ((Date.now() - startedAt) < timeoutMs) {
            await this.syncCachedVoiceToPlayer(guildId, minFreshAt);
            if (isVoiceReady()) return true;
            await new Promise((resolve) => setTimeout(resolve, 250));
        }
        return false;
    }

    shouldRecoverSocketClose(payload) {
        const code = Number(payload?.code);
        return [4006, 4009, 4015].includes(code);
    }

    async waitForPlaybackState(guildId, timeoutMs = 12000, minPosition = 0) {
        const startedAt = Date.now();
        while ((Date.now() - startedAt) < timeoutMs) {
            const player = this.getPlayer(guildId);
            if (player && (player.playing || Number(player.position || 0) > (minPosition + 250))) {
                return true;
            }
            await new Promise((resolve) => setTimeout(resolve, 250));
        }
        return false;
    }

    async refreshVoiceSession(guildId, timeoutMs = 12000) {
        const player = this.getPlayer(guildId);
        const channelId = player?.voiceChannelId || player?.options?.voiceChannelId;
        if (!player || !channelId) return false;

        const refreshAt = Date.now();
        // Old cached packets must not be mistaken for a new Discord voice handshake.
        this.voiceStateCache.delete(guildId);
        this.voiceServerCache.delete(guildId);
        player.voice = {
            ...(player.voice || {}),
            sessionId: null,
            token: null,
            endpoint: null,
            channelId,
        };

        try {
            // Re-sending CONNECT while the bot is already in the channel may not
            // trigger fresh VOICE_STATE_UPDATE / VOICE_SERVER_UPDATE packets.
            // Force a real leave/join transition while keeping the Lavalink player.
            if (typeof player.disconnect === "function") {
                await player.disconnect(true);
                await new Promise((resolve) => setTimeout(resolve, 350));
            }
            await player.connect();
        } catch (error) {
            this.log("warn", "Falha ao reiniciar a conexao de voz durante a recuperacao.", error);
            return false;
        }

        const voiceReady = await this.waitForVoiceSession(guildId, timeoutMs, refreshAt);
        if (!voiceReady) {
            this.log("warn", `Handshake de voz nao renovado (${this.getVoiceSessionDiagnostics(guildId, refreshAt)}).`);
            return false;
        }

        await this.syncCachedVoiceToPlayer(guildId, refreshAt);
        return true;
    }

    async recoverAfterSocketClosed(guildId, payload) {
        if (!this.shouldRecoverSocketClose(payload)) return false;
        if (this.voiceRecovery.has(guildId)) {
            return this.voiceRecovery.get(guildId);
        }

        const recoveryPromise = (async () => {
            const player = this.getPlayer(guildId);
            if (!player?.queue?.current || !player.voiceChannelId) return false;

            const previousPosition = Math.max(0, Math.floor(Number(player.position || 0)));
            const detail = this.shortPayload(payload);
            this.log("warn", `Recuperando sessao de voz invalida${detail ? ` (${detail})` : ""}.`);

            const refreshed = await this.refreshVoiceSession(guildId, 14000);
            if (!refreshed) return false;

            const track = player.queue.current;
            await player.play({
                clientTrack: track,
                position: previousPosition,
                paused: false,
            });

            const restored = await this.waitForPlaybackState(guildId, 12000, previousPosition);
            if (restored) {
                this.lastTrackStartAt.set(guildId, Date.now());
            }
            return restored;
        })().finally(() => {
            this.voiceRecovery.delete(guildId);
        });

        this.voiceRecovery.set(guildId, recoveryPromise);
        return recoveryPromise;
    }

    async connect() {
        if (this.manager?.initiated) {
            return this.manager;
        }

        const debugEnabled = this.parseBoolean(process.env.LAVALINK_DEBUG, false);
        const nodeOptionsList = this.getNodeOptionsList();
        if (!nodeOptionsList.length) {
            throw new Error("Nenhum node Lavalink configurado.");
        }

        if (!this.rawListener) {
            this.rawListener = async (packet) => {
                if (!this.manager) return;
                this.cacheVoicePacket(packet);
                try {
                    await this.manager.sendRawData(packet);
                    if (packet?.t === "VOICE_STATE_UPDATE" || packet?.t === "VOICE_SERVER_UPDATE") {
                        const guildId = packet?.d?.guild_id;
                        if (guildId) {
                            await this.syncCachedVoiceToPlayer(guildId);
                        }
                    }
                } catch (error) {
                    this.log("warn", "Falha ao enviar pacote raw.", error);
                }
            };
            this.client.on("raw", this.rawListener);
        }

        let lastError = null;
        this.connectionAttemptActive = true;

        for (const nodeOptions of nodeOptionsList) {
            try {
                this.manager = new LavalinkManager({
                    nodes: [nodeOptions],
                    sendToShard: (guildId, payload) => {
                        const guild = this.client.guilds.cache.get(guildId);
                        if (guild?.shard) {
                            guild.shard.send(payload);
                        }
                    },
                    client: {
                        id: this.client.user.id,
                        username: this.client.user.username,
                    },
                    autoSkip: true,
                    playerOptions: {
                        defaultSearchPlatform: "ytsearch",
                        onEmptyQueue: {
                            destroyAfterMs: 120000,
                        },
                    },
                    advancedOptions: {
                        enableDebugEvents: debugEnabled,
                        debugOptions: {
                            noAudio: debugEnabled,
                        },
                    },
                });

                this.applyApiVersionCompatibility();
                this.attachEvents();

                await this.manager.init({
                    id: this.client.user.id,
                    username: this.client.user.username,
                });

                await this.waitForUsableNode(20000, true);

                this.connectionAttemptActive = false;
                this.log("info", `Usando node ${nodeOptions.id}`);
                return this.manager;
            } catch (error) {
                lastError = error;
                this.log("warn", `Falha ao conectar no node ${nodeOptions.id}. Tentando o proximo...`, error);

                const failedManager = this.manager;
                const failedNodes = [...(failedManager?.nodeManager?.nodes?.values() || [])];
                for (const node of failedNodes) {
                    try {
                        // Stop the Lavalink client's automatic reconnect timer before
                        // removing listeners; a later node error would otherwise be
                        // emitted as an unhandled EventEmitter "error".
                        await node.destroy?.("ConnectionAttemptFailed", true);
                    } catch {
                        // Continue disposing the rest of the failed manager.
                    }
                }

                try {
                    await failedManager?.nodeManager?.disconnectAll(true, true);
                } catch {
                    // ignore cleanup errors
                }
                try {
                    failedManager?.removeAllListeners();
                    failedManager?.nodeManager?.removeAllListeners();
                } catch {
                    // ignore cleanup errors
                }
                this.manager = null;
            }
        }

        this.connectionAttemptActive = false;
        throw lastError || new Error("Nao foi possivel conectar a nenhum node Lavalink.");
    }

    normalizeRequester(requester) {
        const fallback = this.client.user;
        if (!requester) return fallback;
        if (requester.user) return requester.user;
        if (requester.id && (requester.tag || requester.username)) return requester;
        return fallback;
    }

    getPlayer(guildId) {
        if (!this.manager) return null;
        return this.manager.getPlayer(guildId) || this.manager.players.get(guildId) || null;
    }

    legacyRepeatMode(repeatMode) {
        if (repeatMode === "track") return 1;
        if (repeatMode === "queue") return 2;
        return 0;
    }

    lavalinkRepeatMode(mode) {
        const numeric = Number(mode);
        if (numeric === 1) return "track";
        if (numeric === 2) return "queue";
        return "off";
    }

    isUrl(query) {
        return /^https?:\/\//i.test(String(query || "").trim());
    }

    mapV3LoadType(loadType) {
        const normalized = String(loadType || "").toUpperCase();
        if (normalized === "TRACK_LOADED") return "track";
        if (normalized === "PLAYLIST_LOADED") return "playlist";
        if (normalized === "SEARCH_RESULT") return "search";
        if (normalized === "NO_MATCHES") return "empty";
        if (normalized === "LOAD_FAILED") return "error";
        return normalized.toLowerCase() || "empty";
    }

    normalizeV3Track(rawTrack) {
        if (!rawTrack || typeof rawTrack !== "object") return null;
        const info = rawTrack.info || {};
        return {
            ...rawTrack,
            encoded: rawTrack.encoded || rawTrack.track,
            info: {
                ...info,
                duration: info.duration ?? info.length ?? 0,
            },
        };
    }

    async searchTracksV3(player, attempt, requesterUser) {
        const cleanQuery = String(attempt?.query || "").trim();
        if (!cleanQuery) {
            return { loadType: "empty", tracks: [], exception: null, playlist: null, pluginInfo: {} };
        }

        const identifier = this.isUrl(cleanQuery)
            ? cleanQuery
            : `${attempt?.source ? `${attempt.source}:` : ""}${cleanQuery}`;

        const endpoint = `/loadtracks?identifier=${encodeURIComponent(identifier)}`;
        const raw = await player.node.request(endpoint);
        const loadType = this.mapV3LoadType(raw?.loadType);
        const rawTracks = Array.isArray(raw?.tracks) ? raw.tracks : [];
        const tracks = [];

        for (const rawTrack of rawTracks) {
            const normalizedTrack = this.normalizeV3Track(rawTrack);
            if (!normalizedTrack?.encoded) continue;
            try {
                tracks.push(this.manager.utils.buildTrack(normalizedTrack, requesterUser));
            } catch {
                // Ignore malformed tracks and keep processing the rest.
            }
        }

        const selectedTrackIndex =
            typeof raw?.playlistInfo?.selectedTrack === "number" ? raw.playlistInfo.selectedTrack : -1;

        const playlist = loadType === "playlist"
            ? {
                name: raw?.playlistInfo?.name || null,
                title: raw?.playlistInfo?.name || null,
                author: null,
                thumbnail: selectedTrackIndex >= 0 && tracks[selectedTrackIndex]
                    ? tracks[selectedTrackIndex].info?.artworkUrl || null
                    : null,
                uri: this.isUrl(cleanQuery) ? cleanQuery : null,
                selectedTrack: selectedTrackIndex >= 0 && tracks[selectedTrackIndex] ? tracks[selectedTrackIndex] : null,
                duration: tracks.reduce((acc, cur) => acc + (cur?.info?.duration || 0), 0),
            }
            : null;

        return {
            loadType,
            exception: raw?.exception || null,
            pluginInfo: raw?.pluginInfo || raw?.plugin || {},
            playlist,
            tracks,
        };
    }

    async searchTracks(player, query, requester) {
        // Normalize strings and legacy query objects without ever searching for "[object Object]".
        const queryOptions = query && typeof query === "object" && !Array.isArray(query)
            ? query
            : null;
        const cleanQuery = String(
            queryOptions?.query ?? queryOptions?.url ?? queryOptions?.identifier ?? query ?? ""
        ).trim();
        if (!cleanQuery || cleanQuery === "[object Object]") {
            throw new Error("Consulta vazia ou inválida.");
        }

        const requesterUser = this.normalizeRequester(requester);
        const attempts = [];
        const explicitSource = String(queryOptions?.source || "").trim().toLowerCase();

        if (this.isUrl(cleanQuery)) {
            attempts.push({ query: cleanQuery });
        } else {
            if (explicitSource) attempts.push({ query: cleanQuery, source: explicitSource });
            // Prefer the music catalog for plain text searches. The generic YouTube
            // and SoundCloud catalogs contain many non-music videos and clips.
            for (const source of ["ytmsearch", "ytsearch"]) {
                if (source !== explicitSource) attempts.push({ query: cleanQuery, source });
            }
        }

        const maxRetries = 3;
        let lastError = null;

        for (let retryCount = 0; retryCount < maxRetries; retryCount++) {
            const workingNode = await this.ensureWorkingNode();
            const apiVersion = this.normalizeApiVersion(workingNode?.options?.apiVersion, "v4");

            for (const attempt of attempts) {
                if (apiVersion === "v3") {
                    try {
                        const result = await this.searchTracksV3(player, attempt, requesterUser);
                        if (Array.isArray(result?.tracks) && result.tracks.length > 0) {
                            return result;
                        }
                        if (result?.exception?.message) {
                            lastError = new Error(result.exception.message);
                        }
                    } catch (error) {
                        lastError = error;
                    }
                    continue;
                }

                try {
                    const result = await player.search(attempt, requesterUser, false);
                    if (Array.isArray(result?.tracks) && result.tracks.length > 0) {
                        return result;
                    }
                } catch (error) {
                    const errorMsg = String(error);
                    if (errorMsg.includes("no sourceManagers") || errorMsg.includes("has no sourceManagers")) {
                        this.log("warn", `Node atual nao suporta a busca. Tentando outro node...`);
                        lastError = error;
                        break;
                    }
                    lastError = error;
                }
            }

            if (lastError) {
                const errorMsg = String(lastError);
                if (errorMsg.includes("no sourceManagers") || errorMsg.includes("has no sourceManagers") || errorMsg.includes("Nenhuma musica")) {
                    continue;
                }
            }
        }

        if (lastError) throw lastError;
        throw new Error("Nenhuma musica encontrada para a consulta informada.");
    }

    getTextChannelId(options) {
        if (!options) return null;
        if (options.textChannel?.id) return options.textChannel.id;
        if (options.channel?.id) return options.channel.id;
        if (options.message?.channel?.id) return options.message.channel.id;
        return null;
    }

    async ensureConnectedPlayer(voiceChannel, options = {}) {
        if (!this.manager?.initiated) {
            await this.connect();
        }

        const guildId = voiceChannel.guildId || voiceChannel.guild?.id;
        if (!guildId) {
            throw new Error("Guild invalida para criacao do player.");
        }

        const textChannelId = this.getTextChannelId(options);
        let player = this.getPlayer(guildId);
        const defaults = this.getGuildPlaybackDefaults(guildId);
        const defaultVolume = this.getSanitizedVolume(defaults.defaultvolume);
        let createdNow = false;
        let channelChanged = false;

        if (!player) {
            player = this.manager.createPlayer({
                guildId,
                voiceChannelId: voiceChannel.id,
                textChannelId: textChannelId || undefined,
                volume: defaultVolume,
                selfDeaf: true,
                selfMute: false,
            });
            createdNow = true;
        } else if (player.voiceChannelId !== voiceChannel.id) {
            channelChanged = true;
            await player.changeVoiceState({
                voiceChannelId: voiceChannel.id,
                selfDeaf: true,
                selfMute: false,
            });
        }

        if (textChannelId) {
            player.textChannelId = textChannelId;
            player.options = player.options || {};
            player.options.textChannelId = textChannelId;
        }

        // Preserve a valid Discord voice session when a user only adds another track.
        // Resetting sessionId/token/endpoint on every play can interrupt active playback.
        const voice = player.voice || {};
        const hasVoiceSession = Boolean(
            voice.sessionId &&
            voice.token &&
            voice.endpoint &&
            (!voice.channelId || voice.channelId === player.voiceChannelId)
        );
        const needsConnect = createdNow || channelChanged || !player.connected || !hasVoiceSession;

        if (needsConnect) {
            const connectRequestedAt = Date.now();
            await player.connect();
            const voiceReady = await this.waitForVoiceSession(guildId, 12000, connectRequestedAt);
            if (!voiceReady) {
                this.log(
                    "warn",
                    `Handshake de voz pendente após conectar o player (${this.getVoiceSessionDiagnostics(guildId, connectRequestedAt)}).`,
                );
            }
        }

        if (createdNow) {
            this.autoplayState.set(guildId, Boolean(defaults.defaultautoplay));
            this.getFilterSet(guildId);
            await this.applyFilterState(guildId);
        }

        return player;
    }
    waitForTrackStart(guildId, timeoutMs = 30000, startedAfter = Date.now()) {
        const lastStart = this.lastTrackStartAt.get(guildId) || 0;
        if (lastStart >= startedAfter) {
            const activePlayer = this.getPlayer(guildId);
            return Promise.resolve(activePlayer?.queue?.current || null);
        }

        return new Promise((resolve, reject) => {
            let settled = false;
            let timer = null;
            const cleanup = () => {
                if (timer) clearTimeout(timer);
                this.manager.off("trackStart", onStart);
                this.manager.off("trackError", onTrackError);
                this.manager.off("trackStuck", onTrackStuck);
                this.manager.off("playerSocketClosed", onSocketClosed);
            };

            const resolveOnce = (value) => {
                if (settled) return;
                settled = true;
                cleanup();
                resolve(value);
            };

            const rejectOnce = (error) => {
                if (settled) return;
                settled = true;
                cleanup();
                reject(error instanceof Error ? error : new Error(String(error)));
            };

            timer = setTimeout(async () => {
                try {
                    const player = this.getPlayer(guildId);
                    const voice = player?.voice || {};
                    const socketClosed = this.lastSocketClosedAt.get(guildId);
                    const stuck = this.lastTrackStuckAt.get(guildId);

                    if (
                        socketClosed?.payload &&
                        (socketClosed.at || 0) >= startedAfter &&
                        this.shouldRecoverSocketClose(socketClosed.payload)
                    ) {
                        const recovered = await this.recoverAfterSocketClosed(guildId, socketClosed.payload);
                        if (recovered) {
                            const recoveredPlayer = this.getPlayer(guildId);
                            resolveOnce(recoveredPlayer?.queue?.current || null);
                            return;
                        }
                    }

                    const voiceOk = Boolean(voice.sessionId && voice.token && voice.endpoint);
                    const details = [
                        `playing=${Boolean(player?.playing)}`,
                        `connected=${Boolean(player?.connected)}`,
                        `queue=${Array.isArray(player?.queue?.tracks) ? player.queue.tracks.length : 0}`,
                        `voice=${voiceOk}`,
                        socketClosed?.payload ? `socket=${this.shortPayload(socketClosed.payload)}` : null,
                        stuck?.payload ? `stuck=${this.shortPayload(stuck.payload)}` : null,
                    ].filter(Boolean).join(" ");
                    rejectOnce(new Error(`Lavalink nao iniciou a reproducao (${details}).`));
                } catch (error) {
                    rejectOnce(error);
                }
            }, timeoutMs);

            const onStart = (player, track) => {
                if (player.guildId !== guildId) return;
                resolveOnce(track);
            };

            const onTrackError = (player, track, payload) => {
                if (player.guildId !== guildId) return;
                const exception = payload?.exception || payload || new Error("Falha ao iniciar a musica.");
                rejectOnce(exception);
            };

            const onTrackStuck = (player, track, payload) => {
                if (player.guildId !== guildId) return;
                const detail = this.shortPayload(payload);
                rejectOnce(new Error(`Track presa no Lavalink${detail ? ` (${detail})` : ""}.`));
            };

            const onSocketClosed = (player, payload) => {
                if (player.guildId !== guildId) return;
                if (this.shouldRecoverSocketClose(payload)) {
                    this.recoverAfterSocketClosed(guildId, payload)
                        .then((recovered) => {
                            if (recovered) {
                                const recoveredPlayer = this.getPlayer(guildId);
                                resolveOnce(recoveredPlayer?.queue?.current || null);
                                return;
                            }
                            const detail = this.shortPayload(payload);
                            rejectOnce(new Error(`Conexao de voz fechada pelo Lavalink/Discord${detail ? ` (${detail})` : ""}.`));
                        })
                        .catch((error) => rejectOnce(error));
                    return;
                }
                const detail = this.shortPayload(payload);
                rejectOnce(new Error(`Conexao de voz fechada pelo Lavalink/Discord${detail ? ` (${detail})` : ""}.`));
            };

            this.manager.on("trackStart", onStart);
            this.manager.on("trackError", onTrackError);
            this.manager.on("trackStuck", onTrackStuck);
            this.manager.on("playerSocketClosed", onSocketClosed);
        });
    }

    async play(voiceChannel, query, options = {}) {
        if (!voiceChannel?.id) {
            throw new Error("Canal de voz invalido.");
        }

        const requester = this.normalizeRequester(options.member || options.user || options.requester);
        let player = await this.ensureConnectedPlayer(voiceChannel, options);
        let voiceReady = await this.waitForVoiceSession(player.guildId, 8000);
        if (!voiceReady) {
            voiceReady = await this.refreshVoiceSession(player.guildId, 12000);
        }
        if (!voiceReady) {
            const details = this.getVoiceSessionDiagnostics(player.guildId);
            throw new Error(
                `Conectei ao canal de voz, mas o Discord nao enviou a sessao de voz completa para iniciar a reproducao. (${details})`,
            );
        }
        const result = await this.searchTracks(player, query, requester);

        if (!Array.isArray(result?.tracks) || result.tracks.length === 0) {
            throw new Error("Nenhuma musica encontrada.");
        }

        const isPlaylist = String(result.loadType || "").toLowerCase() === "playlist";
        // A text search returns a list of candidates, not a playlist requested by
        // the user. Queue only the best (first) match; preserve all tracks for
        // actual playlist URLs.
        const selectedTracks = isPlaylist ? result.tracks : result.tracks.slice(0, 1);
        const tracks = selectedTracks.map((track) => {
            track.requester = requester;
            if (track.info) track.info.requester = requester;
            return track;
        });

        const hasCurrentTrack = Boolean(player.queue.current);
        const wasPlaying = Boolean(player.playing || hasCurrentTrack);
        const shouldInsertAtTop = Boolean(options.unshift || options.skip);

        if (shouldInsertAtTop) {
            await player.queue.add(tracks, 0);
        } else {
            await player.queue.add(tracks);
        }

        const shouldWaitForStart = !wasPlaying || Boolean(options.skip);
        const playbackRequestStartedAt = Date.now();
        const recoveryQueue = [
            ...(!options.skip && player.queue.current ? [player.queue.current] : []),
            ...(Array.isArray(player.queue.tracks) ? player.queue.tracks : []),
        ];

        await this.syncCachedVoiceToPlayer(player.guildId);

        try {
            if (options.skip && wasPlaying) {
                await player.skip();
            } else if (!wasPlaying || !player.playing) {
                await player.play();
            }
        } catch (playError) {
            this.log("warn", `Erro ao iniciar playback: ${this.shortError(playError)}. Tentando failover...`);
            try {
                const workingNode = await this.ensureWorkingNode();
                const currentPlayer = this.getPlayer(player.guildId);

                // A manager reconnect creates a fresh player registry. The old player
                // still points at the disconnected node, so restore its queue and voice
                // connection on the player owned by the new manager before retrying.
                if (currentPlayer !== player) {
                    player = await this.ensureConnectedPlayer(voiceChannel, options);
                    let recoveredVoice = await this.waitForVoiceSession(player.guildId, 8000);
                    if (!recoveredVoice) {
                        recoveredVoice = await this.refreshVoiceSession(player.guildId, 12000);
                    }
                    if (!recoveredVoice) {
                        throw new Error(
                            `O player foi recriado apos o failover, mas a sessao de voz nao ficou pronta (${this.getVoiceSessionDiagnostics(player.guildId)}).`,
                        );
                    }
                    if (recoveryQueue.length) {
                        await player.queue.add(recoveryQueue);
                    }
                    await player.play();
                } else {
                    if (player.node !== workingNode && !player.node?.connected) {
                        await player.changeNode(workingNode);
                    }
                    if (options.skip && wasPlaying) {
                        await player.skip();
                    } else if (!wasPlaying || !player.playing) {
                        await player.play();
                    }
                }
            } catch (retryError) {
                this.log("error", `Falha no playback apos failover: ${this.shortError(retryError)}`);
            }
        }

        let startedTrack = null;
        if (shouldWaitForStart) {
            startedTrack = await this.waitForTrackStart(player.guildId, 30000, playbackRequestStartedAt);
        }

        return {
            player,
            tracks,
            result,
            startedPlayback: shouldWaitForStart,
            startedTrack,
        };
    }

    async skip(guildId) {
        let player = this.getPlayer(guildId);
        if (player) {
            try {
                await player.skip();
            } catch (e) {
                this.log("warn", `Erro no skip: ${this.shortError(e)}. Tentando failover...`);
                const upcomingTracks = Array.isArray(player.queue?.tracks) ? [...player.queue.tracks] : [];
                const voiceChannelId = player.voiceChannelId || player.options?.voiceChannelId;
                const textChannelId = player.textChannelId || player.options?.textChannelId;
                const repeatMode = player.repeatMode;
                const volume = Number(player.volume);
                const workingNode = await this.ensureWorkingNode();
                const currentPlayer = this.getPlayer(guildId);

                if (currentPlayer !== player) {
                    if (!voiceChannelId) {
                        throw new Error("Nao foi possivel recuperar o canal de voz do player apos o failover.");
                    }
                    const voiceChannel = this.client.channels.cache.get(voiceChannelId) || {
                        id: voiceChannelId,
                        guildId,
                    };
                    player = await this.ensureConnectedPlayer(voiceChannel, {
                        textChannel: textChannelId ? { id: textChannelId } : undefined,
                    });
                    let voiceReady = await this.waitForVoiceSession(guildId, 8000);
                    if (!voiceReady) {
                        voiceReady = await this.refreshVoiceSession(guildId, 12000);
                    }
                    if (!voiceReady) {
                        throw new Error(
                            `O player foi recriado apos o failover, mas a sessao de voz nao ficou pronta (${this.getVoiceSessionDiagnostics(guildId)}).`,
                        );
                    }
                    if (!upcomingTracks.length) {
                        throw new Error("Nao ha proxima musica na fila para iniciar apos o failover.");
                    }
                    if (repeatMode) {
                        await player.setRepeatMode(repeatMode);
                    }
                    if (Number.isFinite(volume)) {
                        await player.setVolume(volume);
                    }
                    await player.queue.add(upcomingTracks);
                    await player.play();
                    return player;
                }

                if (player.node !== workingNode && !player.node?.connected) {
                    await player.changeNode(workingNode);
                }
                await player.skip();
                return player;
            }
        }
        return player;
    }

    async stop(guildId) {
        const player = this.getPlayer(guildId);
        if (player) {
            await player.destroy("Disconnected");
        }
    }

    async pause(guildId) {
        const player = this.getPlayer(guildId);
        if (player) {
            await player.pause();
        }
    }

    async resume(guildId) {
        const player = this.getPlayer(guildId);
        if (player) {
            await player.resume();
        }
    }

    async setVolume(guildId, volume) {
        const player = this.getPlayer(guildId);
        if (player) {
            await player.setVolume(Number(volume));
        }
    }

    async seek(guildId, positionInSeconds) {
        const player = this.getPlayer(guildId);
        if (player) {
            const positionMs = Math.max(0, Math.floor(Number(positionInSeconds) * 1000));
            await player.seek(positionMs);
        }
    }

    async shuffle(guildId) {
        const player = this.getPlayer(guildId);
        if (player) {
            await player.queue.shuffle();
        }
    }

    async setRepeatMode(guildId, mode) {
        const player = this.getPlayer(guildId);
        if (player) {
            await player.setRepeatMode(this.lavalinkRepeatMode(mode));
        }
    }

    getAutoplay(guildId) {
        return this.autoplayState.get(guildId) === true;
    }

    async toggleAutoplay(guildId) {
        const nextValue = !this.getAutoplay(guildId);
        this.autoplayState.set(guildId, nextValue);
        return nextValue;
    }

    getGuildPlaybackDefaults(guildId) {
        const fallback = {
            defaultvolume: 50,
            defaultautoplay: false,
            defaultfilters: [],
        };

        if (!this.client?.settings) return fallback;

        try {
            this.client.settings.ensure(guildId, fallback);
            const stored = this.client.settings.get(guildId) || {};
            return {
                defaultvolume: Number(stored.defaultvolume),
                defaultautoplay: Boolean(stored.defaultautoplay),
                defaultfilters: Array.isArray(stored.defaultfilters) ? stored.defaultfilters : fallback.defaultfilters,
            };
        } catch {
            return fallback;
        }
    }

    getSanitizedVolume(value) {
        const parsed = Number(value);
        if (!Number.isFinite(parsed)) return 50;
        return Math.max(1, Math.min(150, Math.round(parsed)));
    }

    getFilterSet(guildId) {
        if (!this.filterState.has(guildId)) {
            const seeded = new Set();
            try {
                const defaults = this.getGuildPlaybackDefaults(guildId).defaultfilters;
                const configuredFilters = new Set(Object.keys(this.client?.distube?.customFilters || {}));
                for (const filterName of this.normalizeFilterCombination(defaults)) {
                    if (filterName === "clear" || !configuredFilters.has(filterName)) continue;
                    seeded.add(filterName);
                }
            } catch {
                // ignore and fallback to empty set
            }
            this.filterState.set(guildId, seeded);
        }
        return this.filterState.get(guildId);
    }

    normalizeFilters(value) {
        const list = Array.isArray(value) ? value : [value];
        return list
            .flat(2)
            .filter(Boolean)
            .map((entry) => String(entry).trim().toLowerCase())
            .filter(Boolean);
    }

    normalizeFilterCombination(filters) {
        const exclusiveModes = new Set(["customspeed", "nightcore", "vaporwave", "8d", "surrounding", "pulsator"]);
        const normalized = this.normalizeFilters(filters);
        const lastModeIndex = normalized.reduce(
            (lastIndex, name, index) => exclusiveModes.has(name) ? index : lastIndex,
            -1,
        );
        return normalized.filter((name, index) => !exclusiveModes.has(name) || index === lastModeIndex);
    }

    getCustomFilterDefinition(filterName) {
        const key = String(filterName || "").trim().toLowerCase();
        if (!key) return "";
        const customFilters = this.client?.distube?.customFilters || {};
        const legacyFilters = this.client?.distube?.filters || {};
        const value = customFilters[key] ?? legacyFilters[key] ?? "";
        return String(value || "");
    }

    parseNumericInDefinition(definition, matcher) {
        const source = String(definition || "");
        const match = source.match(matcher);
        if (!match) return null;
        const value = Number(match[1]);
        return Number.isFinite(value) ? value : null;
    }

    getBassLevelFromFilter(filterName) {
        const name = String(filterName || "").toLowerCase();
        const numbered = name.match(/^bassboost(\d{1,2})$/);
        if (numbered) {
            const parsed = Number(numbered[1]);
            if (Number.isFinite(parsed)) return Math.max(0, Math.min(20, parsed));
        }

        if (name === "lightbass") return 8;
        if (name === "heavybass") return 20;
        if (name === "bassboost") return 15;
        if (name === "purebass") return 20;
        if (name === "subboost") return 10;
        if (name === "earrape") return 20;

        const fromDefinition = this.parseNumericInDefinition(
            this.getCustomFilterDefinition(name),
            /bass=g=([-+]?\d+(\.\d+)?)/i,
        );
        if (fromDefinition === null) return null;
        return Math.max(0, Math.min(20, fromDefinition));
    }

    getTrebleLevelFromFilter(filterName) {
        const name = String(filterName || "").toLowerCase();
        if (name === "treble") return 5;
        const fromDefinition = this.parseNumericInDefinition(
            this.getCustomFilterDefinition(name),
            /treble=g=([-+]?\d+(\.\d+)?)/i,
        );
        if (fromDefinition === null) return null;
        return Math.max(-20, Math.min(20, fromDefinition));
    }

    getSpeedLevelFromFilter(filterName) {
        const name = String(filterName || "").toLowerCase();
        if (name !== "customspeed") return null;
        const fromDefinition = this.parseNumericInDefinition(
            this.getCustomFilterDefinition(name),
            /atempo=([-+]?\d+(\.\d+)?)/i,
        );
        if (fromDefinition === null || fromDefinition <= 0) return null;
        return Math.max(0.25, Math.min(3, fromDefinition));
    }

    buildEqualizerFromFilters(activeFilters) {
        const bands = Array.from({ length: 15 }, (_, band) => ({ band, gain: 0 }));
        const clampGain = (value) => Math.max(-0.25, Math.min(1, value));
        const addGain = (band, gain) => {
            if (!Number.isInteger(band) || band < 0 || band > 14) return;
            bands[band].gain = clampGain(bands[band].gain + gain);
        };

        for (const filterName of activeFilters) {
            const bass = this.getBassLevelFromFilter(filterName);
            if (bass !== null) {
                const strength = Math.max(0, Math.min(1, bass / 20));
                addGain(0, 0.6 * strength);
                addGain(1, 0.5 * strength);
                addGain(2, 0.35 * strength);
                addGain(3, 0.18 * strength);
            }

            const treble = this.getTrebleLevelFromFilter(filterName);
            if (treble !== null) {
                const strength = treble / 20;
                addGain(10, 0.12 * strength);
                addGain(11, 0.2 * strength);
                addGain(12, 0.28 * strength);
                addGain(13, 0.3 * strength);
                addGain(14, 0.24 * strength);
            }
        }

        return bands.filter((entry) => Math.abs(entry.gain) >= 0.01);
    }

    async applyFilterState(guildId) {
        const player = this.getPlayer(guildId);
        if (!player?.filterManager) return;

        const filterSet = this.getFilterSet(guildId);
        const configuredFilters = new Set(Object.keys(this.client?.distube?.customFilters || {}));
        for (const filterName of filterSet) {
            if (filterName === "clear" || !configuredFilters.has(filterName)) filterSet.delete(filterName);
        }
        const compatibleFilters = this.normalizeFilterCombination([...filterSet]);
        filterSet.clear();
        for (const filterName of compatibleFilters) filterSet.add(filterName);
        const activeFilters = [...filterSet];
        const activeSet = new Set(activeFilters);
        const fm = player.filterManager;
        const failures = [];

        const safeApply = async (label, executor) => {
            try {
                await executor();
            } catch (error) {
                this.log("warn", `Falha ao aplicar filtro "${label}".`, error);
                failures.push(label);
            }
        };

        await safeApply("reset", () => fm.resetFilters());

        if (activeSet.has("nightcore")) {
            await safeApply("nightcore", () => fm.toggleNightcore());
        } else if (activeSet.has("vaporwave")) {
            await safeApply("vaporwave", () => fm.toggleVaporwave());
        }
        if (activeSet.has("karaoke")) {
            await safeApply("karaoke", () => fm.toggleKaraoke());
        }
        if (activeSet.has("vibrato")) {
            await safeApply("vibrato", () => fm.toggleVibrato());
        }
        if (activeSet.has("tremolo")) {
            await safeApply("tremolo", () => fm.toggleTremolo());
        }
        if (activeSet.has("8d")) {
            await safeApply("8d", () => fm.toggleRotation(0.08));
        } else if (activeSet.has("pulsator")) {
            await safeApply("pulsator", () => fm.toggleRotation(1));
        } else if (activeSet.has("surrounding")) {
            await safeApply("surrounding", () => fm.toggleRotation(0.2));
        }

        const customSpeed = this.getSpeedLevelFromFilter("customspeed");
        if (activeSet.has("customspeed") && customSpeed && customSpeed !== 1) {
            await safeApply("customspeed", () => fm.setSpeed(customSpeed));
        }

        const equalizer = this.buildEqualizerFromFilters(activeFilters);
        if (equalizer.length > 0) {
            await safeApply("equalizer", () => fm.setEQ(equalizer));
        }

        if (activeSet.has("earrape")) {
            await safeApply("earrape", () => fm.setVolume(1.35));
        }

        if (failures.length) {
            throw new Error(`Falha ao aplicar: ${[...new Set(failures)].join(", ")}.`);
        }
    }

    createFiltersFacade(player) {
        const guildId = player.guildId;
        const getNames = () => [...this.getFilterSet(guildId)];
        const updateFilters = async (mutate) => {
            const set = this.getFilterSet(guildId);
            const previous = [...set];
            mutate(set);
            try {
                await this.applyFilterState(guildId);
            } catch (error) {
                set.clear();
                for (const name of previous) set.add(name);
                await this.applyFilterState(guildId).catch(() => {});
                throw error;
            }
            return getNames();
        };

        return {
            get names() {
                return getNames();
            },
            get collection() {
                return new Map(getNames().map((name) => [name, true]));
            },
            has: (name) => this.getFilterSet(guildId).has(String(name || "").toLowerCase()),
            set: async (filters) => updateFilters((set) => {
                set.clear();
                const configuredFilters = new Set(Object.keys(this.client?.distube?.customFilters || {}));
                const normalized = this.normalizeFilterCombination(filters)
                    .filter((filterName) => filterName !== "clear" && configuredFilters.has(filterName));
                for (const filterName of normalized) {
                    set.add(filterName);
                }
            }),
            add: async (filters) => {
                const normalized = this.normalizeFilters(filters);
                return updateFilters((set) => {
                    if (normalized.includes("clear")) {
                        set.clear();
                        return;
                    }
                    const configuredFilters = new Set(Object.keys(this.client?.distube?.customFilters || {}));
                    const supported = this.normalizeFilterCombination([...set, ...normalized])
                        .filter((filterName) => filterName !== "clear" && configuredFilters.has(filterName));
                    set.clear();
                    for (const filterName of supported) set.add(filterName);
                });
            },
            remove: async (filters) => updateFilters((set) => {
                for (const filterName of this.normalizeFilters(filters)) {
                    set.delete(filterName);
                }
            }),
            clear: async () => updateFilters((set) => set.clear()),
        };
    }

    trackToSong(track) {
        const info = track?.info || {};
        const requester = this.normalizeRequester(track?.requester || info?.requester || track?.userData?.requester);
        const durationSec = Number.isFinite(info.duration) ? Math.floor(info.duration / 1000) : 0;
        const stats = this.extractStatsFromTrack(track);

        return {
            name: info.title || "Sem titulo",
            url: info.uri || "",
            streamURL: info.uri || "",
            duration: durationSec,
            formattedDuration: this.formatDuration(durationSec),
            thumbnail: info.artworkUrl || info.thumbnail || (info.identifier ? `https://img.youtube.com/vi/${info.identifier}/mqdefault.jpg` : null),
            id: info.identifier || null,
            user: requester,
            requester,
            isStream: Boolean(info.isStream),
            views: stats.views ?? 0,
            likes: stats.likes ?? 0,
            dislikes: stats.dislikes ?? 0,
            __track: track,
        };
    }

    getSongs(player) {
        const tracks = [];
        if (player.queue.current) tracks.push(player.queue.current);
        if (Array.isArray(player.queue.tracks) && player.queue.tracks.length > 0) {
            tracks.push(...player.queue.tracks);
        }
        return tracks.map((track) => this.trackToSong(track));
    }

    getPreviousSongs(player) {
        if (!Array.isArray(player.queue.previous)) return [];
        return player.queue.previous.map((track) => this.trackToSong(track));
    }

    async removeFromQueue(player, index, amount = 1) {
        const start = Number(index);
        const total = Math.max(1, Number(amount) || 1);
        if (!Number.isFinite(start) || start <= 0) {
            throw new Error("Nao e possivel remover a musica atual (indice 0).");
        }

        const startTrackIndex = start - 1;
        if (startTrackIndex >= player.queue.tracks.length) return [];

        const indexes = [];
        for (let i = 0; i < total; i += 1) {
            const current = startTrackIndex + i;
            if (current < player.queue.tracks.length) {
                indexes.push(current);
            }
        }

        if (indexes.length === 0) return [];
        await player.queue.remove(indexes.length === 1 ? indexes[0] : indexes);
        return indexes;
    }

    async clearQueue(player) {
        if (!player.queue.tracks.length) return;
        await player.queue.splice(0, player.queue.tracks.length);
    }

    async moveQueueSong(player, fromIndex, toIndex) {
        const from = Number(fromIndex);
        const to = Number(toIndex);

        if (!Number.isFinite(from) || from <= 0) {
            throw new Error("Indice de origem invalido.");
        }
        if (!Number.isFinite(to) || to <= 0) {
            throw new Error("Indice de destino invalido.");
        }

        const sourceTrackIndex = from - 1;
        if (sourceTrackIndex >= player.queue.tracks.length) {
            throw new Error("A musica de origem nao existe na fila.");
        }

        const track = player.queue.tracks[sourceTrackIndex];
        await player.queue.splice(sourceTrackIndex, 1);

        const destinationTrackIndex = Math.min(Math.max(to - 1, 0), player.queue.tracks.length);
        await player.queue.splice(destinationTrackIndex, 0, track);
    }

    async jumpToSong(player, position) {
        const target = Number(position);
        if (!Number.isFinite(target) || target < 0) {
            throw new Error("Posicao invalida.");
        }

        if (target === 0) {
            try {
                await player.seek(0);
            } catch (e) {
                this.log("warn", `Erro ao fazer seek: ${this.shortError(e)}. Tentando encontrar node funcional...`);
                await this.ensureWorkingNode();
                await player.seek(0);
            }
            return;
        }

        try {
            await player.skip(target);
        } catch (e) {
            this.log("warn", `Erro ao pular musica: ${this.shortError(e)}. Tentando encontrar node funcional...`);
            await this.ensureWorkingNode();
            await player.skip(target);
        }
    }

    async playPrevious(player) {
        const previousTrack = await player.queue.shiftPrevious();
        if (!previousTrack) {
            throw new Error("Nao ha musicas anteriores.");
        }

        if (player.queue.current) {
            await player.queue.splice(0, 0, player.queue.current);
        }

        try {
            await player.play({ clientTrack: previousTrack });
        } catch (e) {
            this.log("warn", `Erro ao tocar musica anterior: ${this.shortError(e)}. Tentando failover...`);
            await this.ensureWorkingNode();
            await player.play({ clientTrack: previousTrack });
        }
        await this.waitForTrackStart(player.guildId, 10000);
    }

    createQueueWrapper(player) {
        const wrapper = {
            stop: async () => this.stop(player.guildId),
            skip: async () => this.skip(player.guildId),
            pause: async () => this.pause(player.guildId),
            resume: async () => this.resume(player.guildId),
            setVolume: async (volume) => this.setVolume(player.guildId, volume),
            seek: async (position) => this.seek(player.guildId, position),
            shuffle: async () => this.shuffle(player.guildId),
            setRepeatMode: async (mode) => this.setRepeatMode(player.guildId, mode),
            toggleAutoplay: async () => this.toggleAutoplay(player.guildId),
            jump: async (position) => this.jumpToSong(player, position),
            previous: async () => this.playPrevious(player),
            clear: async () => this.clearQueue(player),
            move: async (fromIndex, toIndex) => this.moveQueueSong(player, fromIndex, toIndex),
            remove: async (index, amount = 1) => {
                if (typeof index === "undefined") {
                    return this.stop(player.guildId);
                }
                return this.removeFromQueue(player, index, amount);
            },
            addToQueue: async (song, position) => {
                const track = song?.__track;
                if (!track) return;
                const destination = Math.max(0, (Number(position) || 1) - 1);
                await player.queue.splice(destination, 0, track);
            },
        };

        Object.defineProperties(wrapper, {
            id: { enumerable: true, get: () => player.guildId },
            songs: { enumerable: true, get: () => this.getSongs(player) },
            previousSongs: { enumerable: true, get: () => this.getPreviousSongs(player) },
            volume: { enumerable: true, get: () => player.volume },
            repeatMode: { enumerable: true, get: () => this.legacyRepeatMode(player.repeatMode) },
            autoplay: {
                enumerable: true,
                get: () => this.getAutoplay(player.guildId),
                set: (value) => {
                    this.autoplayState.set(player.guildId, Boolean(value));
                    return true;
                },
            },
            playing: { enumerable: true, get: () => player.playing },
            paused: { enumerable: true, get: () => player.paused },
            stopped: { enumerable: true, get: () => false },
            currentTime: { enumerable: true, get: () => Math.floor((player.position || 0) / 1000) },
            formattedCurrentTime: {
                enumerable: true,
                get: () => this.formatDuration(Math.floor((player.position || 0) / 1000)),
            },
            formattedDuration: {
                enumerable: true,
                get: () => {
                    const totalMs = player.queue.utils.totalDuration();
                    return this.formatDuration(Math.floor(totalMs / 1000));
                },
            },
            voiceChannel: {
                enumerable: true,
                get: () => ({ id: player.voiceChannelId }),
            },
            textChannel: {
                enumerable: true,
                get: () => ({ id: player.textChannelId }),
            },
            filters: {
                enumerable: true,
                get: () => this.createFiltersFacade(player),
            },
        });

        return wrapper;
    }

    getQueue(guildId) {
        const player = this.getPlayer(guildId);
        if (!player) return null;
        return this.createQueueWrapper(player);
    }

    formatDuration(seconds) {
        if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
        const hours = Math.floor(seconds / 3600);
        const mins = Math.floor((seconds % 3600) / 60);
        const secs = Math.floor(seconds % 60);

        if (hours > 0) {
            return `${hours}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
        }

        return `${mins}:${String(secs).padStart(2, "0")}`;
    }

    get lavalink() {
        return this.manager;
    }
}

module.exports = LavalinkManagerWrapper;
