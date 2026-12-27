const { recordProgress } = require("../economyProgress");

/** Eventos do Lavalink repassados para o bot. */
module.exports = (Base) => class LavalinkEvents extends Base {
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
            if (this.guessGames.has(player.guildId)) return;
            this.ensureTrackStats(track).catch(() => {});
            const requester = this.normalizeRequester(track?.requester || track?.info?.requester);
            // Músicas do autoplay são pedidas pelo próprio bot.
            if (/^\d{17,20}$/.test(requester?.id) && !requester.bot && requester.id !== this.client.user?.id) {
                recordProgress(requester.id, { today: { songs: 1 }, stats: { songs: 1 } });
            }
            this.rememberTrack(player.guildId, track);
            this.emit("playSong", player, track, payload);
            this.refillAutoplay(player).catch((error) => this.log("warn", `Fila infinita falhou: ${this.shortError(error)}`));
        });

        this.manager.on("trackEnd", (player, track, payload) => {
            if (this.guessGames.has(player.guildId)) return;
            this.emit("finishSong", player, track, payload);
        });

        this.manager.on("queueEnd", (player, track, payload) => {
            if (this.guessGames.has(player.guildId)) return;
            this.emit("finish", player, track, payload);
        });

        this.manager.on("playerDestroy", (player, reason) => {
            this.autoplayState.delete(player.guildId);
            this.playHistory.delete(player.guildId);
            this.guessGames.get(player.guildId)?.stop("left");
            this.filterState.delete(player.guildId);
            this.emit("empty", player, reason);
        });

        this.manager.on("trackError", (player, track, payload) => {
            const exception = payload?.exception || payload || new Error("Track error");
            this.lastTrackErrorAt.set(player.guildId, {
                at: Date.now(),
                payload,
            });
            // O jogo troca de música sozinho quando uma falha.
            if (this.guessGames.has(player.guildId)) return;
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
};
