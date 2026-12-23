/** Sessao de voz do Discord e recuperacao de quedas. */
module.exports = (Base) => class LavalinkVoice extends Base {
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
};
