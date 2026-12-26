/** Estado do player e transmissão ao vivo (Server-Sent Events) para a página da fila. */
const { MESSAGES, getAccessLevel } = require("./playerAccess");

const TICK_MS = 1000;
const HEARTBEAT_MS = 25000;
/** Diferença de posição que indica um salto na música, e não só o tempo passando. */
const DRIFT_MS = 1500;
const MAX_CLIENTS = 1000;
const MAX_CLIENTS_PER_GUILD = 200;
const MAX_PENDING_BYTES = 1024 * 1024;

const songKey = (song) => String(song?.id || song?.url || song?.name || "");
const httpsOrNull = (url) => (/^https:\/\//i.test(String(url || "")) ? url : null);

const presentSong = (song) => ({
  key: songKey(song),
  name: song.name,
  url: httpsOrNull(song.url),
  cover: httpsOrNull(song.thumbnail),
  duration: song.duration,
  isStream: song.isStream,
  // O YouTube Music chama os canais automáticos de "Artista - Topic".
  artist: String(song.artist || "").replace(/ - Topic$/, ""),
  requester: song.user?.username || "Desconhecido",
});

function readPlayer(queue) {
  if (!queue?.songs?.length) return { active: false, songs: [] };
  const songs = queue.songs;
  return {
    active: true,
    paused: Boolean(queue.paused),
    volume: queue.volume,
    repeatMode: queue.repeatMode,
    autoplay: Boolean(queue.autoplay),
    songs: songs.map(presentSong),
  };
}

/**
 * O relógio do Lavalink continua somando tempo com a música pausada. Ao pausar,
 * a posição fica congelada até chegar uma medida nova do servidor de áudio.
 */
function resolvePosition(clock, paused, hold, now) {
  if (!clock) return { position: 0, hold: null };
  if (!paused) return { position: clock.position, hold: null };
  const held = hold || { at: now, position: clock.position };
  return { position: clock.changedAt > held.at ? clock.lastPosition : held.position, hold: held };
}

function createPlayerHub({ client, now = Date.now, tickMs = TICK_MS }) {
  const rooms = new Map();
  let total = 0;

  const read = (guildId, hold = null) => {
    const queue = client.distube.getQueue(guildId);
    const player = readPlayer(queue);
    const resolved = resolvePosition(player.active ? queue.clock : null, player.paused, hold, now());
    return { queue, player, position: Math.max(0, Math.round(resolved.position)), hold: resolved.hold };
  };

  const describeAccess = (viewer, queue) => {
    const level = getAccessLevel({ client, ...viewer, queue });
    return { level, message: MESSAGES[level] };
  };

  /** Estado completo para uma pessoa, usado ao abrir a página. */
  const getState = (guildId, viewer) => {
    const { queue, player, position } = read(guildId, rooms.get(guildId)?.hold);
    return { ...player, position, access: describeAccess(viewer, queue) };
  };

  const send = (subscriber, event, data) => {
    // Quem não lê o que recebe acumularia memória no bot.
    if (subscriber.res.writableLength > MAX_PENDING_BYTES) return subscriber.res.destroy();
    return subscriber.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  const tick = (guildId) => {
    const room = rooms.get(guildId);
    if (!room) return;
    const time = now();
    const { queue, player, position, hold } = read(guildId, room.hold);
    room.hold = hold;

    const signature = JSON.stringify(player);
    const expected = room.position + (player.paused ? 0 : time - room.positionAt);
    const jumped = player.active && Math.abs(position - expected) > DRIFT_MS;
    if (jumped || signature !== room.signature) Object.assign(room, { position, positionAt: time });

    for (const subscriber of room.subscribers) {
      const access = describeAccess(subscriber.viewer, queue);
      if (signature !== subscriber.signature || access.level !== subscriber.level) {
        Object.assign(subscriber, { signature, level: access.level });
        send(subscriber, "state", { ...player, position, access });
      } else if (jumped) {
        send(subscriber, "clock", { position });
      }
    }
    room.signature = signature;

    if (time - room.heartbeatAt >= HEARTBEAT_MS) {
      room.heartbeatAt = time;
      for (const { res } of room.subscribers) res.write(": ping\n\n");
    }
  };

  const safeTick = (guildId) => {
    try {
      tick(guildId);
    } catch (error) {
      console.error("[dashboard][player] Falha ao transmitir o estado:", error?.message || error);
    }
  };

  /** Devolve false quando não há mais vagas. */
  const subscribe = (guildId, viewer, res) => {
    let room = rooms.get(guildId);
    if (total >= MAX_CLIENTS || (room?.subscribers.size || 0) >= MAX_CLIENTS_PER_GUILD) return false;

    if (!room) {
      room = { subscribers: new Set(), hold: null, signature: null, position: 0, positionAt: now(), heartbeatAt: now() };
      room.timer = setInterval(() => safeTick(guildId), tickMs);
      room.timer.unref?.();
      rooms.set(guildId, room);
    }
    const subscriber = { viewer, res, signature: null, level: null };
    room.subscribers.add(subscriber);
    total += 1;

    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.on("close", () => {
      if (!room.subscribers.delete(subscriber)) return;
      total -= 1;
      if (room.subscribers.size > 0) return;
      clearInterval(room.timer);
      rooms.delete(guildId);
    });
    safeTick(guildId);
    return true;
  };

  return { getState, notify: safeTick, subscribe, get size() { return total; } };
}

module.exports = { createPlayerHub, resolvePosition, songKey };
