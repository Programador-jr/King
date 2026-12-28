/** Controles de reproducao. */
const { rememberPanelChannel } = require("../panelChannel");
const { toLavalinkData } = require("../playlistStore");

module.exports = (Base) => class LavalinkPlayback extends Base {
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
        if (textChannelId && !options.isAutomaticChannel) rememberPanelChannel(this.client, this.client?.channels?.cache?.get(textChannelId));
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

    /** Remonta faixas salvas sem nova busca. Faixas que o Lavalink recusar ficam de fora. */
    buildSavedTracks(savedTracks, requester) {
        const tracks = [];
        for (const saved of savedTracks) {
            try {
                tracks.push(this.manager.utils.buildTrack(toLavalinkData(saved), requester));
            } catch (error) {
                this.log("warn", `Faixa salva invalida ignorada: ${this.shortError(error)}`);
            }
        }
        return tracks;
    }

    /** Põe faixas salvas na fila de um player que já está tocando. */
    async addSavedTracks(player, savedTracks, member) {
        const requester = this.normalizeRequester(member);
        const tracks = this.buildSavedTracks(savedTracks, requester);
        for (const track of tracks) {
            track.requester = requester;
            if (track.info) track.info.requester = requester;
        }
        if (tracks.length) await player.queue.add(tracks, this.insertionIndex(player));
        return tracks;
    }

    async playSavedTracks(voiceChannel, savedTracks, options = {}) {
        return this.play(voiceChannel, null, { ...options, savedTracks });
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
        const result = options.savedTracks
            ? { loadType: "playlist", tracks: this.buildSavedTracks(options.savedTracks, requester) }
            : await this.searchTracks(player, query, requester);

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
            await player.queue.add(tracks, this.insertionIndex(player));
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
                            { cause: playError },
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
                // Sem outra música, encerra a atual em vez de falhar: a fila infinita continua ou a contagem começa.
                await player.skip(0, false);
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
                        throw new Error("Nao foi possivel recuperar o canal de voz do player apos o failover.", { cause: e });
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
                            { cause: e },
                        );
                    }
                    if (!upcomingTracks.length) {
                        throw new Error("Nao ha proxima musica na fila para iniciar apos o failover.", { cause: e });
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
                await player.skip(0, false);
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
};
