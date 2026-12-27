/** Busca de faixas nas APIs v3 e v4. */
const { youtubeRadio, youtubeVideoId } = require("../relatedSongs");
const { resolveQuery } = require("../musicSearch");

/** Depois de uma falha, a busca do Lavalink fica de lado por este tempo. */
const SEARCH_PAUSE_MS = 5 * 60 * 1000;

module.exports = (Base) => class LavalinkSearch extends Base {
    normalizeRequester(requester) {
        const fallback = this.client.user;
        if (!requester) return fallback;
        if (requester.user) return requester.user;
        if (requester.id && (requester.tag || requester.username)) return requester;
        return fallback;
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

    /** Resultado completo da busca, sem entrar em canal de voz. */
    async searchWithoutPlayer(query, requester) {
        const node = await this.ensureWorkingNode();
        return this.searchTracks({ node, search: (...args) => node.search(...args) }, query, requester);
    }

    /** Busca sem entrar em canal de voz. Texto devolve so a melhor opcao; link de playlist devolve todas. */
    async findTracks(query, requester) {
        const result = await this.searchWithoutPlayer(query, requester);
        const isPlaylist = String(result.loadType || "").toLowerCase() === "playlist";
        return isPlaylist ? result.tracks : result.tracks.slice(0, 1);
    }

    /** only: aceita apenas a faixa com esse código, e não o resto da rádio. */
    pickResult(result, only) {
        const tracks = Array.isArray(result?.tracks) ? result.tracks : [];
        if (!only) return tracks.length ? result : null;
        const track = tracks.find((item) => item.info?.identifier === only);
        return track ? { ...result, loadType: "track", playlist: null, tracks: [track] } : null;
    }

    /**
     * Busca de reserva: acha o vídeo pelo próprio bot e carrega pela rádio, que o Lavalink ainda lê.
     * Serve para quando o YouTube limita a busca do Lavalink. Devolve null se também não achar.
     */
    async searchFallback(player, query, requesterUser) {
        try {
            const videoId = youtubeVideoId((await this.resolveQuery(query))?.url);
            if (!videoId) return null;
            const found = this.pickResult(await player.search({ query: youtubeRadio(videoId) }, requesterUser, false), videoId);
            return found && { ...found, loadType: "search" };
        } catch (error) {
            this.log("warn", `Busca de reserva falhou: ${this.shortError(error)}`);
            return null;
        }
    }

    resolveQuery(query) {
        return resolveQuery(query);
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
            // O Lavalink costuma falhar em links de um vídeo só, mas lê a rádio que começa por ele.
            const videoId = youtubeVideoId(cleanQuery);
            if (videoId) attempts.push({ query: youtubeRadio(videoId), only: videoId });
        } else {
            if (explicitSource) attempts.push({ query: cleanQuery, source: explicitSource });
            // Prefer the music catalog for plain text searches. The generic YouTube
            // and SoundCloud catalogs contain many non-music videos and clips.
            for (const source of ["ytmsearch", "ytsearch"]) {
                if (source !== explicitSource) attempts.push({ query: cleanQuery, source });
            }
        }

        const isText = !this.isUrl(cleanQuery);
        if (isText && Date.now() < this.searchPausedUntil) {
            const found = await this.searchFallback(player, cleanQuery, requesterUser);
            if (found) return found;
        }

        const maxRetries = 3;
        let lastError = null;

        for (let retryCount = 0; retryCount < maxRetries; retryCount++) {
            const workingNode = await this.ensureWorkingNode();
            const apiVersion = this.normalizeApiVersion(workingNode?.options?.apiVersion, "v4");

            for (const { only, ...attempt } of attempts) {
                if (apiVersion === "v3") {
                    try {
                        const result = await this.searchTracksV3(player, attempt, requesterUser);
                        const found = this.pickResult(result, only);
                        if (found) return found;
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
                    const found = this.pickResult(result, only);
                    if (found) return found;
                    if (result?.exception?.message) {
                        this.log("warn", `Busca recusada pelo Lavalink (${attempt.query}): ${this.shortError(result.exception)}`);
                        if (isText) {
                            const alreadyTried = Date.now() < this.searchPausedUntil;
                            this.searchPausedUntil = Date.now() + SEARCH_PAUSE_MS;
                            const fallback = alreadyTried ? null : await this.searchFallback(player, cleanQuery, requesterUser);
                            if (fallback) return fallback;
                            throw new Error("A busca de músicas está fora do ar agora. Tente de novo em alguns minutos.");
                        }
                    }
                } catch (error) {
                    const errorMsg = String(error);
                    if (errorMsg.includes("fora do ar")) throw error;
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
};
