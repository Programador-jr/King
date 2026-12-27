/** Fila infinita: mantém músicas relacionadas prontas depois das que as pessoas pediram. */
const { describe, pickRelated, youtubeRadio } = require("../relatedSongs");
const { getListenerIds } = require("../skipVote");

/** Completa até READY quando restam menos de REFILL_BELOW, para o "A seguir" nunca ficar vazio. */
const READY = 5;
const REFILL_BELOW = 3;
const MAX_HISTORY = 150;
const MAX_SEEDS = 3;

module.exports = (Base) => class LavalinkAutoplay extends Base {
    isAutoTrack(track) {
        return Boolean(track) && this.normalizeRequester(track.requester || track.info?.requester)?.id === this.client.user?.id;
    }

    getAutoplay(guildId) {
        return this.autoplayState.get(guildId) === true;
    }

    /** Desligar tira da fila só o que o King escolheu. */
    async setAutoplay(guildId, enabled) {
        this.autoplayState.set(guildId, Boolean(enabled));
        const player = this.getPlayer(guildId);
        if (!player) return Boolean(enabled);
        if (enabled) {
            await this.refillAutoplay(player);
        } else {
            for (let index = player.queue.tracks.length - 1; index >= 0; index -= 1) {
                if (this.isAutoTrack(player.queue.tracks[index])) await player.queue.splice(index, 1);
            }
        }
        return Boolean(enabled);
    }

    async toggleAutoplay(guildId) {
        return this.setAutoplay(guildId, !this.getAutoplay(guildId));
    }

    rememberTrack(guildId, track) {
        const history = this.playHistory.get(guildId) || [];
        history.push({ ...describe(track), track, requested: !this.isAutoTrack(track) });
        this.playHistory.set(guildId, history.slice(-MAX_HISTORY));
    }

    async youtubeIdOf(player, track) {
        const { identifier, sourceName, title, author } = track.info || {};
        if (sourceName === "youtube" && identifier) return identifier;
        const found = await this.searchTracks(player, `${author || ""} ${title || ""}`.trim(), this.client.user);
        return found.tracks[0]?.info?.identifier || null;
    }

    async findRelated(player, count, firstSeed = null) {
        const history = this.playHistory.get(player.guildId) || [];
        const queued = [player.queue.current, ...player.queue.tracks].filter(Boolean);
        const heard = [...history, ...queued.map(describe)];
        // Parte do último pedido de alguém, para o estilo não ir mudando sozinho. Quando ele se esgota, segue das mais recentes.
        const recent = [...queued].reverse().concat(history.map(({ track }) => track).reverse());
        const requested = queued.filter((track) => !this.isAutoTrack(track)).at(-1) || history.filter((entry) => entry.requested).at(-1)?.track;
        const seeds = [...new Map([firstSeed || requested, ...recent].filter(Boolean).map((track) => [track.info?.identifier, track])).values()].slice(0, MAX_SEEDS);

        const picked = [];
        for (const seed of seeds) {
            if (picked.length >= count) break;
            try {
                const videoId = await this.youtubeIdOf(player, seed);
                if (!videoId) continue;
                const radio = await this.searchTracks(player, youtubeRadio(videoId), this.client.user);
                picked.push(...pickRelated(radio.tracks, { heard: [...heard, ...picked.map(describe)], count: count - picked.length }));
            } catch (error) {
                this.log("warn", `Busca de musicas relacionadas falhou: ${this.shortError(error)}`);
            }
        }
        return picked;
    }

    /** Uma busca por vez em cada servidor: duas ao mesmo tempo trariam as mesmas músicas. */
    refillAutoplay(player) {
        const { guildId } = player;
        const running = this.autoplayRefills.get(guildId);
        if (running) return running;
        const task = this.runRefill(player).finally(() => this.autoplayRefills.delete(guildId));
        this.autoplayRefills.set(guildId, task);
        return task;
    }

    /** Sem ninguém no canal a fila infinita para, e o King sai como em qualquer fim de fila. */
    hasListeners(player) {
        const channel = this.client.channels?.cache?.get(player.voiceChannelId);
        return !channel?.members || getListenerIds(channel).length > 0;
    }

    async runRefill(player) {
        const { guildId } = player;
        const wanted = () => this.getAutoplay(guildId) && !this.guessGames.has(guildId) && (player.repeatMode || "off") === "off"
            && this.getPlayer(guildId) === player && this.hasListeners(player);
        if (!wanted() || player.queue.tracks.length >= REFILL_BELOW) return 0;
        const tracks = await this.findRelated(player, READY - player.queue.tracks.length);
        // Alguém pode ter desligado ou parado o bot durante a busca.
        if (!tracks.length || !wanted()) return 0;
        for (const track of tracks) {
            track.requester = this.client.user;
            if (track.info) track.info.requester = this.client.user;
        }
        await player.queue.add(tracks);
        this.emit("queueRefilled", guildId);
        return tracks.length;
    }

    /** Uma música relacionada, em nome de quem pediu a atual. */
    async addRelatedSong(player) {
        const [track] = await this.findRelated(player, 1, player.queue.current);
        if (!track) throw new Error("Nao encontrei uma musica relacionada.");
        track.requester = this.normalizeRequester(player.queue.current?.requester);
        if (track.info) track.info.requester = track.requester;
        await player.queue.add(track, this.insertionIndex(player));
        return this.trackToSong(track);
    }

    /** Pedidos das pessoas entram antes das músicas escolhidas pela fila infinita. */
    insertionIndex(player) {
        const index = player.queue.tracks.findIndex((track) => this.isAutoTrack(track));
        return index === -1 ? undefined : index;
    }
};
