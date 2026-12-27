/** Fila de cada servidor, no formato que os comandos usam. */
module.exports = (Base) => class LavalinkQueue extends Base {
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
            /** Escolhida pela fila infinita, e não por alguém. */
            auto: this.isAutoTrack(track),
            artist: info.author || "",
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
            addRelatedSong: async () => this.addRelatedSong(player),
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
            },
            playing: { enumerable: true, get: () => player.playing },
            paused: { enumerable: true, get: () => player.paused },
            stopped: { enumerable: true, get: () => false },
            /** Posicao em ms e quando o Lavalink a mediu pela ultima vez. */
            clock: {
                enumerable: true,
                get: () => ({
                    position: player.position || 0,
                    lastPosition: player.lastPosition || 0,
                    changedAt: player.lastPositionChange || 0,
                }),
            },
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
        if (!player || this.guessGames.has(guildId)) return null;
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
};
