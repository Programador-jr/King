const fs = require("node:fs");
const path = require("node:path");
const { LavalinkManager } = require("lavalink-client");
const WebSocket = require("ws");

/** Escolha dos nos, conexao e troca quando um deles falha. */
module.exports = (Base) => class LavalinkNodes extends Base {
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

        const configPath = path.join(__dirname, "..", "..", "botconfig", "lavalink.json");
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
                        // Último recurso da fila infinita, se a busca feita durante a música não trouxe nada.
                        onEmptyQueue: { autoPlayFunction: (player) => this.refillAutoplay(player) },
                        // Sem destroyAfterMs: o evento "finish" decide se o bot sai do canal (modo 24/7).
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
                        // Último recurso da fila infinita, se a busca feita durante a música não trouxe nada.
                        onEmptyQueue: { autoPlayFunction: (player) => this.refillAutoplay(player) },
                        // Sem destroyAfterMs: o evento "finish" decide se o bot sai do canal (modo 24/7).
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

    get lavalink() {
        return this.manager;
    }
};
