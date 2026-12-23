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

/** Visualizacoes e curtidas das faixas. */
module.exports = (Base) => class LavalinkTrackStats extends Base {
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
};
