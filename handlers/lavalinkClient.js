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
        this.autoplayRefills = new Map();
        this.playHistory = new Map();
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
}

module.exports = LavalinkManagerWrapper;
