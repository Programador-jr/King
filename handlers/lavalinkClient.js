const { EventEmitter } = require("node:events");

// Cada parte acrescenta seus metodos a classe da anterior, e todas compartilham o mesmo `this`.
const LavalinkBase = [
    require("./lavalink/logging"),
    require("./lavalink/trackStats"),
    require("./lavalink/nodes"),
    require("./lavalink/events"),
    require("./lavalink/voice"),
    require("./lavalink/search"),
    require("./lavalink/filters"),
    require("./lavalink/queue"),
    require("./lavalink/playback"),
    require("./lavalink/autoplay"),
].reduce((Base, extend) => extend(Base), EventEmitter);

class LavalinkManagerWrapper extends LavalinkBase {
    constructor(client) {
        super();
        this.client = client;
        this.manager = null;
        this.rawListener = null;
        this.autoplayState = new Map();
        /** Partidas do Adivinhe a música por servidor. Durante uma, a fila fica escondida para não entregar a resposta. */
        this.guessGames = new Map();
        this.autoplayRefills = new Map();
        this.playHistory = new Map();
        /** Pedidos em andamento por servidor: a contagem para sair do canal espera por eles. */
        this.pendingPlays = new Map();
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
        this.searchPausedUntil = 0;
        this.connectionAttemptActive = false;
    }

    async play(voiceChannel, ...args) {
        const guildId = voiceChannel?.guildId || voiceChannel?.guild?.id;
        if (this.guessGames.has(guildId)) throw new Error("Há uma partida de Adivinhe a música em andamento. Peça a música quando ela terminar.");
        this.pendingPlays.set(guildId, (this.pendingPlays.get(guildId) || 0) + 1);
        try {
            return await super.play(voiceChannel, ...args);
        } finally {
            const pending = this.pendingPlays.get(guildId) - 1;
            if (pending > 0) this.pendingPlays.set(guildId, pending);
            else this.pendingPlays.delete(guildId);
        }
    }
}

module.exports = LavalinkManagerWrapper;
