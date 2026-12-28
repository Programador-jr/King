/**
 * Toca no próprio navegador, sem canal de voz, pelo player oficial do YouTube. O estado tem o mesmo formato
 * do player do Discord, então as telas do King Player servem para os dois.
 */
window.createWebPlayer = ({ container, request, notify, onChange }) => {
  const API_URL = "https://www.youtube.com/iframe_api";
  const RESTART_AFTER_S = 5;
  const STUCK_MS = 6000;
  const MAX_HISTORY = 50;
  const { PLAYING, PAUSED, ENDED } = { PLAYING: 1, PAUSED: 2, ENDED: 0 };

  let queue = [];
  let history = [];
  let paused = false;
  let volume = 80;
  let repeatMode = 0;
  let autoplay = true;
  let frame = null;
  let isReady = false;
  let videos = [];
  let wanted = null;
  let turn = 0;
  let stuckTimer = null;
  let failures = 0;
  const resolved = new Map();

  const present = (track) => ({ key: track.id, name: track.title, artist: track.artist, cover: track.cover, duration: track.duration, isStream: Boolean(track.isStream), requester: "você" });
  const getState = () => ({ active: queue.length > 0, paused, volume, repeatMode, autoplay, songs: queue.map(present), access: { level: "full" }, position: position() * 1000 });
  const position = () => (isReady ? frame.getCurrentTime?.() || 0 : 0);
  const change = () => onChange(getState());

  /** O YouTube precisa saber de que site vem o pedido, por isso o quadro tem a própria regra de referência. */
  const createFrame = (videoId) => new Promise((resolve, reject) => {
    const build = () => {
      const node = document.createElement("iframe");
      const options = new URLSearchParams({ enablejsapi: "1", origin: window.location.origin, autoplay: "1", playsinline: "1", controls: "0", disablekb: "1", fs: "0", rel: "0", iv_load_policy: "3" });
      node.title = "Capa da música no YouTube. Toque para pausar ou continuar.";
      node.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
      node.allowFullscreen = true;
      node.referrerPolicy = "strict-origin-when-cross-origin";
      node.src = `https://www.youtube.com/embed/${videoId}?${options}`;
      container.replaceChildren(node);
      frame = new window.YT.Player(node, { events: { onReady: () => {
        isReady = true;
        frame.setVolume(volume);
        // A pessoa pode ter trocado de música enquanto o player abria.
        if (wanted !== videoId) frame.loadVideoById(wanted);
        resolve();
      }, onStateChange, onError } });
    };
    if (window.YT?.Player) return build();
    window.onYouTubeIframeAPIReady = build;
    const script = document.createElement("script");
    script.src = API_URL;
    script.addEventListener("error", () => { script.remove(); reject(new Error("Não consegui abrir o player do YouTube. Confira a internet ou o bloqueador de anúncios.")); });
    return document.head.append(script);
  });

  const getVideos = (track) => {
    if (!resolved.has(track.id)) {
      const pending = request(`/api/player/videos/${encodeURIComponent(track.id)}`).then((data) => data.videos);
      pending.catch(() => resolved.delete(track.id));
      resolved.set(track.id, pending);
    }
    return resolved.get(track.id);
  };

  const show = async (videoId) => {
    wanted = videoId;
    if (!container.childElementCount) await createFrame(videoId);
    else if (isReady) frame.loadVideoById(videoId);
    clearTimeout(stuckTimer);
    // Alguns celulares só deixam começar com um toque no próprio player.
    stuckTimer = setTimeout(() => {
      if ([-1, 5].includes(frame?.getPlayerState?.())) notify("Toque na capa para começar.", "info");
    }, STUCK_MS);
  };

  /** Mantém a fila infinita com o que vem depois e já procura o vídeo da próxima. */
  const prepareNext = async (videoId) => {
    const current = turn;
    if (autoplay && queue.length < 2 && !repeatMode) {
      const { tracks } = await request(`/api/player/related/${videoId}`).catch(() => ({ tracks: [] }));
      if (current !== turn || !autoplay || queue.length > 1) return;
      const nameOf = ({ title, artist }) => `${title}|${artist}`.toLowerCase();
      const heard = new Set([...history, ...queue].flatMap((track) => [track.id, nameOf(track)]));
      queue.push(...tracks.filter((track) => !heard.has(track.id) && !heard.has(nameOf(track))));
      change();
    }
    if (queue[1]) await getVideos(queue[1]).catch(() => {});
  };

  const start = async () => {
    const current = ++turn;
    const [track] = queue;
    paused = false;
    change();
    if (!track) {
      clearTimeout(stuckTimer);
      if (isReady) frame.stopVideo();
      return;
    }
    try {
      const found = await getVideos(track);
      if (current !== turn) return;
      videos = [...found];
      await show(videos[0]);
      if (current === turn) prepareNext(found[0]);
    } catch (error) {
      if (current === turn) fail(error.message);
    }
  };

  /** Uma música que não toca é pulada. Cinco seguidas param a fila, para não percorrer tudo em silêncio. */
  const fail = (message) => {
    notify(message, "error");
    failures += 1;
    if (failures >= 5 || queue.length < 2) {
      failures = 0;
      queue = [];
      return void start();
    }
    return next();
  };

  const next = ({ isEnd = false } = {}) => {
    if (isEnd && repeatMode === 1) {
      frame.seekTo(0, true);
      return frame.playVideo();
    }
    const [done] = queue;
    if (done) history = [...history, done].slice(-MAX_HISTORY);
    queue = queue.slice(1);
    if (repeatMode === 2 && done) queue.push(done);
    return start();
  };

  function onStateChange({ data }) {
    if (data === ENDED && queue.length) return void next({ isEnd: true });
    if (data === PLAYING) { clearTimeout(stuckTimer); failures = 0; }
    if (![PLAYING, PAUSED].includes(data)) return;
    paused = data === PAUSED;
    change();
  }
  /** Vídeo removido ou sem permissão para tocar em outros sites: tenta outra gravação da mesma música. */
  function onError() {
    videos.shift();
    if (videos.length) show(videos[0]);
    else fail(`"${queue[0]?.title || "Esta música"}" não pode tocar no navegador. No canal de voz ela toca.`);
  }

  /** now troca a música atual. Sem isso, as faixas vão para o fim do que a pessoa pediu. */
  const play = (tracks, now) => {
    if (!tracks.length) return;
    if (!now && queue.length) {
      queue = [...queue, ...tracks];
      change();
      return;
    }
    const [done] = queue;
    if (done) history = [...history, done].slice(-MAX_HISTORY);
    queue = [...tracks, ...queue.slice(1)];
    start();
  };

  const control = (action, { index, to, seconds, volume: level } = {}) => {
    if (!queue.length) return undefined;
    switch (action) {
      case "toggle_pause":
        paused = !paused;
        if (paused) frame?.pauseVideo?.(); else frame?.playVideo?.();
        return change();
      case "skip": return next();
      case "previous": {
        const before = history.at(-1);
        if (position() > RESTART_AFTER_S || !before) { frame?.seekTo?.(0, true); return change(); }
        history = history.slice(0, -1);
        queue = [before, ...queue];
        return start();
      }
      case "play_index":
        history = [...history, ...queue.slice(0, index)].slice(-MAX_HISTORY);
        queue = queue.slice(index);
        return start();
      case "move": {
        const rest = [...queue];
        rest.splice(to, 0, ...rest.splice(index, 1));
        queue = rest;
        return change();
      }
      case "shuffle": {
        const rest = queue.slice(1);
        for (let last = rest.length - 1; last > 0; last -= 1) {
          const other = Math.floor(Math.random() * (last + 1));
          [rest[last], rest[other]] = [rest[other], rest[last]];
        }
        queue = [queue[0], ...rest];
        return change();
      }
      case "loop_cycle": repeatMode = (repeatMode + 1) % 3; return change();
      case "toggle_autoplay":
        autoplay = !autoplay;
        change();
        return autoplay && videos[0] ? prepareNext(videos[0]) : undefined;
      case "set_volume": volume = level; frame?.setVolume?.(level); return change();
      case "seek_seconds": frame?.seekTo?.(seconds, true); return undefined;
      default: return undefined;
    }
  };
  const pause = () => { if (queue.length && !paused) control("toggle_pause"); };

  return { control, getState, isActive: () => queue.length > 0, pause, play, position };
};
