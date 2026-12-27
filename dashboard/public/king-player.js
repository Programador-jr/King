/** King Player: navega, busca e controla o King no canal de voz em que a pessoa está. */
(() => {
  const root = document.getElementById("kp");
  const byId = (id) => document.getElementById(id);
  const RECENT_KEY = "king-player-recentes";
  const MAX_RECENT = 12;
  const NEXT_SHOWN = 15;
  const VOICE_CHECK_MS = 10000;
  const LOOPS = ["desligado", "música", "fila"];

  let voice;
  let state = { active: false, songs: [] };
  let clock = { positionMs: 0, at: performance.now() };
  let source = null;
  let retryTimer = null;
  let playlists = [];
  let currentView = root.dataset.screen;
  let backView = "home";
  let openList = null;
  let seeking = false;
  let changingVolume = false;
  let loadToken = 0;

  const seek = byId("kp-seek");
  const song = () => (state.active ? state.songs[0] : null);
  const access = () => state.access?.level;
  const canControl = () => access() === "full";
  const formatTime = (value) => {
    const seconds = Math.max(0, Math.floor(value || 0));
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    return `${hours ? `${hours}:${String(minutes).padStart(2, "0")}` : minutes}:${String(seconds % 60).padStart(2, "0")}`;
  };
  const count = (total) => (total === 1 ? "1 música" : `${total} músicas`);
  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const icon = (name) => {
    const node = element("i", `fas ${name}`);
    node.setAttribute("aria-hidden", "true");
    return node;
  };
  const iconButton = (name, label, onClick) => {
    const button = element("button", "kp-icon");
    button.type = "button";
    button.title = label;
    button.setAttribute("aria-label", label);
    button.append(icon(name));
    button.addEventListener("click", onClick);
    return button;
  };
  const image = (cover) => {
    const node = element("img");
    node.src = cover || root.dataset.fallbackCover;
    node.alt = "";
    node.loading = "lazy";
    node.addEventListener("error", () => { node.src = root.dataset.fallbackCover; }, { once: true });
    return node;
  };
  const notify = (message, type) => window.showToast?.(message, type);

  const request = async (path, body) => {
    let response;
    try {
      response = await fetch(path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { headers: { Accept: "application/json" } });
    } catch {
      throw new Error("Sem conexão. Confira a internet e tente de novo.");
    }
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) {
      window.location.href = "/login?redirect=%2Fplayer";
      throw new Error("Entre de novo para continuar.");
    }
    if (!response.ok || !data.ok) throw new Error(data.message || "Não consegui concluir agora.");
    return data;
  };
  /** Trava o botão enquanto o pedido anda, para um toque duplo não tocar duas vezes. */
  const withBusy = async (button, run) => {
    if (button?.dataset.busy) return;
    if (button) { button.dataset.busy = "1"; button.setAttribute("aria-busy", "true"); }
    try {
      await run();
    } catch (error) {
      notify(error.message, "error");
    } finally {
      if (button) { delete button.dataset.busy; button.removeAttribute("aria-busy"); }
    }
  };

  /* ---------- Tocar ---------- */

  const readRecent = () => {
    try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || []; } catch { return []; }
  };
  const addRecent = (track) => {
    try { localStorage.setItem(RECENT_KEY, JSON.stringify([track, ...readRecent().filter(({ id }) => id !== track.id)].slice(0, MAX_RECENT))); } catch { /* sem espaço ou navegação privada */ }
    renderRecent();
  };
  /** Quem não pode trocar a música atual coloca na fila. */
  const playTrack = (track, button, now = !song() || canControl()) => withBusy(button, async () => {
    const { message } = await request("/api/player/play", { id: track.id, now });
    addRecent({ id: track.id, title: track.title, artist: track.artist, cover: track.cover, duration: track.duration });
    notify(message, "success");
    checkVoice();
  });
  const playList = (list, button, now) => withBusy(button, async () => {
    const { message } = await request("/api/player/play", { playlist: { scope: list.scope, name: list.name }, now });
    notify(message, "success");
    checkVoice();
  });

  const createTrack = (track, { onRemove } = {}) => {
    const row = element("div", `kp-track${song()?.key === track.id ? " is-current" : ""}`);
    row.dataset.id = track.id;
    const main = element("button", "kp-track-main");
    main.type = "button";
    main.setAttribute("aria-label", `Tocar ${track.title}${track.artist ? `, de ${track.artist}` : ""}`);
    const text = element("span", "kp-track-text");
    text.append(element("b", "", track.title), element("small", "", track.artist));
    main.append(image(track.cover), text, element("time", "", track.isStream ? "Ao vivo" : formatTime(track.duration)));
    main.addEventListener("click", () => playTrack(track, main));
    row.append(main, iconButton("fa-plus", `Colocar ${track.title} na fila`, (event) => playTrack(track, event.currentTarget, false)));
    row.append(onRemove
      ? iconButton("fa-trash", `Remover ${track.title} da playlist`, (event) => onRemove(event.currentTarget))
      : iconButton("fa-folder-plus", `Salvar ${track.title} em uma playlist`, () => openSaveSheet(track)));
    return row;
  };
  const showTracks = (container, tracks, empty, options) => {
    container.replaceChildren(...(tracks.length ? tracks.map((track) => createTrack(track, options?.(track))) : [element("p", "kp-empty", empty)]));
  };
  const showLoading = (container) => container.replaceChildren(...Array.from({ length: 6 }, () => element("div", "kp-skeleton")));

  /** Carrega uma lista e descarta a resposta se a pessoa já abriu outra. */
  const loadInto = async (container, load, show) => {
    const token = ++loadToken;
    showLoading(container);
    container.setAttribute("aria-busy", "true");
    try {
      const data = await load();
      if (token === loadToken) show(data);
    } catch (error) {
      if (token === loadToken) container.replaceChildren(element("p", "kp-empty", error.message));
    } finally {
      container.removeAttribute("aria-busy");
    }
  };

  /* ---------- Telas ---------- */

  const showView = (view) => {
    currentView = view;
    root.dataset.screen = view;
    root.querySelectorAll("[data-panel]").forEach((panel) => { panel.hidden = panel.dataset.panel !== view; });
    const tab = { lyrics: "now", tracks: backView }[view] || view;
    root.querySelectorAll(".k-tabs [data-view]").forEach((button) => {
      if (button.dataset.view === tab) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
    if (view !== "tracks") openList = null;
    if (["home", "search", "playlists"].includes(view)) backView = view;
    window.scrollTo({ top: 0 });
    if (view === "search") byId("kp-query").focus({ preventScroll: true });
    if (view === "lyrics") loadLyrics();
    renderBar();
    paint();
  };
  /** A barra só aparece onde a música atual não está na tela inteira. */
  const renderBar = () => { byId("kp-bar").hidden = !song() || currentView === "now"; };
  const openTracks = ({ title, meta = "", actions = [] }) => {
    byId("kp-list-title").textContent = title;
    byId("kp-list-meta").textContent = meta;
    byId("kp-list-actions").replaceChildren(...actions);
    showView("tracks");
    byId("kp-main").focus({ preventScroll: true });
  };
  const textButton = (className, name, label, onClick) => {
    const button = element("button", className);
    button.type = "button";
    button.append(icon(name), label);
    button.addEventListener("click", onClick);
    return button;
  };

  const openTheme = (button) => {
    const title = button.textContent.trim();
    openTracks({ title, meta: "Uma mistura que muda ao longo do dia" });
    return loadInto(byId("kp-list-tracks"), () => request(`/api/player/mix/${button.dataset.themeId}`), ({ tracks }) => showTracks(byId("kp-list-tracks"), tracks, "Não encontrei músicas agora."));
  };

  const openPlaylist = (list) => {
    const container = byId("kp-list-tracks");
    openTracks({ title: list.name, meta: list.scope === "servidor" ? "Playlist do servidor" : "" });
    openList = list;
    return loadInto(container, () => request(`/api/player/playlist?${new URLSearchParams({ scope: list.scope, name: list.name })}`), ({ playlist }) => {
      const isMine = playlist.scope === "usuario";
      const actions = playlist.tracks.length ? [
        textButton("k-btn is-main", "fa-play", "Tocar", (event) => playList(list, event.currentTarget, !song() || canControl())),
        textButton("k-btn", "fa-plus", "Pôr na fila", (event) => playList(list, event.currentTarget, false)),
      ] : [];
      if (isMine) actions.push(iconButton("fa-trash", "Excluir playlist", () => openDeleteSheet(list)));
      byId("kp-list-actions").replaceChildren(...actions);
      byId("kp-list-meta").textContent = `${count(playlist.tracks.length)}${isMine ? "" : ", do servidor"}`;
      showTracks(container, playlist.tracks, "Ainda vazia. Busque uma música e toque no ícone de salvar.", (track) => (isMine ? {
        onRemove: (button) => withBusy(button, async () => {
          const { message } = await request("/api/player/playlists", { action: "remove", name: list.name, entry: track.entry });
          notify(message, "success");
          await loadPlaylists();
          if (openList === list) openPlaylist(list);
        }),
      } : {}));
    });
  };

  const createCard = (list) => {
    const card = element("button", "kp-card");
    card.type = "button";
    const cover = element("span", "kp-card-cover");
    cover.append(list.cover ? image(list.cover) : icon("fa-music"));
    card.append(cover, element("b", "", list.name), element("small", "", `${count(list.total)}${list.scope === "servidor" ? ", do servidor" : ""}`));
    card.addEventListener("click", () => openPlaylist(list));
    return card;
  };
  const renderPlaylists = () => {
    const mine = playlists.filter(({ scope }) => scope === "usuario");
    byId("kp-cards").replaceChildren(...(playlists.length ? playlists.map(createCard) : [element("p", "kp-empty", "Você ainda não tem playlists.")]));
    byId("kp-home-lists").hidden = !mine.length;
    byId("kp-home-cards").replaceChildren(...mine.slice(0, 6).map(createCard));
  };
  const loadPlaylists = async () => {
    try {
      ({ playlists } = await request("/api/player/playlists"));
      renderPlaylists();
    } catch (error) {
      byId("kp-cards").replaceChildren(element("p", "kp-empty", error.message));
    }
  };
  function renderRecent() {
    const recent = readRecent();
    byId("kp-recent").hidden = !recent.length;
    showTracks(byId("kp-recent-tracks"), recent, "");
  }

  /* ---------- Folha de playlists ---------- */

  const sheet = byId("kp-sheet");
  let sheetSubmit = null;
  const openSheet = ({ title, text = "", options = [], submitLabel, needsName = true, isDanger = false, onSubmit }) => {
    byId("kp-sheet-title").textContent = title;
    byId("kp-sheet-text").textContent = text;
    byId("kp-sheet-options").replaceChildren(...options);
    byId("kp-sheet-name").value = "";
    byId("kp-sheet-name").hidden = !needsName;
    byId("kp-sheet-name").required = needsName;
    byId("kp-sheet-submit").textContent = submitLabel;
    byId("kp-sheet-submit").className = `k-btn ${isDanger ? "is-danger" : "is-main"}`;
    sheetSubmit = onSubmit;
    sheet.showModal();
  };
  const createPlaylist = async (name) => {
    const { message } = await request("/api/player/playlists", { action: "create", name });
    return message;
  };
  const saveTrack = async (name, track) => {
    const { message } = await request("/api/player/playlists", { action: "add", name, id: track.id });
    notify(message, "success");
    sheet.close();
    await loadPlaylists();
  };
  function openSaveSheet(track) {
    const options = playlists.filter(({ scope }) => scope === "usuario").map((list) => {
      const button = element("button", "k-btn");
      button.type = "button";
      button.append(element("span", "", list.name), element("small", "", count(list.total)));
      button.addEventListener("click", () => withBusy(button, () => saveTrack(list.name, track)));
      return button;
    });
    openSheet({
      title: "Salvar em uma playlist", text: track.title, options, submitLabel: "Criar e salvar",
      onSubmit: async (name) => { await createPlaylist(name); await saveTrack(name, track); },
    });
  }
  const openNewSheet = () => openSheet({
    title: "Nova playlist", submitLabel: "Criar",
    onSubmit: async (name) => { notify(await createPlaylist(name), "success"); sheet.close(); await loadPlaylists(); },
  });
  const openDeleteSheet = (list) => openSheet({
    title: `Excluir "${list.name}"?`, text: "As músicas dela saem da sua conta e não dá para desfazer.", needsName: false, isDanger: true, submitLabel: "Excluir",
    onSubmit: async () => {
      const { message } = await request("/api/player/playlists", { action: "delete", name: list.name });
      notify(message, "success");
      sheet.close();
      await loadPlaylists();
      showView("playlists");
    },
  });
  byId("kp-sheet-form").addEventListener("submit", (event) => {
    event.preventDefault();
    withBusy(byId("kp-sheet-submit"), () => sheetSubmit(byId("kp-sheet-name").value.trim()));
  });

  /* ---------- Tocando agora ---------- */

  const position = () => {
    const seconds = (clock.positionMs + (state.paused ? 0 : performance.now() - clock.at)) / 1000;
    return song()?.duration ? Math.min(song().duration, seconds) : seconds;
  };
  const fill = (input) => input.style.setProperty("--fill", `${(Number(input.value) / (Number(input.max) || 1)) * 100}%`);
  const renderClock = () => {
    if (!song()) return;
    if (!seeking) seek.value = String(Math.floor(position()));
    const ratio = Number(seek.value) / (Number(seek.max) || 1);
    const played = Math.round(ratio * bars.length);
    bars.forEach((bar, index) => bar.classList.toggle("is-on", index < played));
    byId("kp-bar").style.setProperty("--played", `${ratio * 100}%`);
    byId("kp-time").textContent = formatTime(seek.value);
    renderLine();
  };

  /* ---------- Onda e cor da capa ---------- */

  const BARS = 60;
  const wave = byId("kp-wave");
  const bars = Array.from({ length: BARS }, () => element("i"));
  wave.prepend(...bars);
  /** Desenho fixo para cada música. É a barra de posição, não uma medida do som. */
  const drawWave = (key) => {
    let seed = 7;
    for (const letter of key) seed = (seed * 31 + letter.charCodeAt(0)) % 9973;
    bars.forEach((bar, index) => {
      const height = 18 + Math.abs(Math.sin(index * 0.31 + seed) * Math.cos(index * 0.083 + seed * 2)) * 62 + Math.abs(Math.sin(index * 2.3 + seed)) * 20;
      bar.style.height = `${Math.round(height)}%`;
    });
  };

  const TINTS = ["--k-bg", "--k-1", "--k-2", "--k-line", "--k-muted", "--k-accent", "--k-on-accent"];
  let shownKey = null;
  let tint = null;
  /** A cor da capa vale só na música atual e na letra. O resto do site continua preto e azul. */
  const paint = () => {
    const style = document.documentElement.style;
    const active = tint && song() && ["now", "lyrics"].includes(currentView);
    if (!active) return TINTS.forEach((name) => style.removeProperty(name));
    const { hue, saturation } = tint;
    const tone = (amount, light) => `hsl(${hue} ${Math.round(saturation * amount)}% ${light}%)`;
    const tones = [tone(52, 7), tone(42, 12), tone(38, 18), tone(34, 23), tone(30, 72), tone(100, 68), tone(60, 8)];
    return TINTS.forEach((name, index) => style.setProperty(name, tones[index]));
  };
  const changeSong = async (current) => {
    shownKey = current.key;
    drawWave(current.key);
    lyrics = null;
    if (currentView === "lyrics") loadLyrics();
    const data = await request(`/api/queue/${voice.guildId}/color`).catch(() => null);
    // A resposta pode chegar depois de outra troca de música.
    if (shownKey !== current.key) return;
    tint = data?.key === current.key ? data.color : null;
    paint();
  };

  /* ---------- Letra ---------- */

  const FOLLOW_PAUSE_MS = 4000;
  let lyrics = null;
  let lyricsToken = 0;
  let scrolledAt = 0;
  async function loadLyrics() {
    const box = byId("kp-lyrics");
    if (lyrics?.key === shownKey) return;
    const token = ++lyricsToken;
    lyrics = { key: shownKey, lines: [], index: -1 };
    box.classList.remove("is-synced");
    box.replaceChildren(element("p", "", "Procurando a letra"));
    if (!song()) return box.replaceChildren(element("p", "", "Nada tocando agora."));
    try {
      const data = await request(`/api/queue/${voice.guildId}/lyrics`);
      if (token !== lyricsToken) return;
      const synced = Boolean(data.lines?.length);
      lyrics.lines = synced ? data.lines : [];
      box.classList.toggle("is-synced", synced);
      const rows = synced ? data.lines.map(({ time, text }) => {
        const row = element("button", "", text || "\u2022\u2022\u2022");
        row.type = "button";
        row.disabled = seek.disabled;
        row.addEventListener("click", () => seekTo(time));
        return row;
      }) : data.lyrics.split(/\r?\n/).map((text) => element("p", "", text));
      box.replaceChildren(...rows, element("small", "", `Letra: ${data.song.source}`));
      lyrics.rows = rows;
      scrolledAt = 0;
      renderLine();
    } catch (error) {
      if (token === lyricsToken) box.replaceChildren(element("p", "", error.message));
    }
  }
  function renderLine() {
    if (currentView !== "lyrics" || !lyrics?.lines.length) return;
    const seconds = position();
    const index = lyrics.lines.findLastIndex(({ time }) => time <= seconds);
    if (index === lyrics.index) return;
    lyrics.rows[lyrics.index]?.classList.remove("is-on");
    lyrics.index = index;
    lyrics.rows[index]?.classList.add("is-on");
    // Quem rolou para ler outra parte não é puxado de volta na hora.
    if (performance.now() - scrolledAt < FOLLOW_PAUSE_MS && scrolledAt) return;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    (lyrics.rows[index] || lyrics.rows[0]).scrollIntoView({ block: "center", behavior: smooth ? "smooth" : "auto" });
  }
  for (const name of ["wheel", "touchmove"]) window.addEventListener(name, () => { scrolledAt = performance.now(); }, { passive: true });

  const render = () => {
    const current = song();
    renderBar();
    root.classList.toggle("is-empty", !current);
    byId("kp-now-song").hidden = !current;
    byId("kp-now-empty").hidden = Boolean(current);
    root.querySelectorAll(".kp-track[data-id]").forEach((row) => row.classList.toggle("is-current", row.dataset.id === current?.key));
    if (!current) {
      shownKey = null;
      tint = null;
      paint();
      if (currentView === "lyrics") showView("now");
      return;
    }
    if (current.key !== shownKey) changeSong(current);

    const cover = current.cover || root.dataset.fallbackCover;
    for (const id of ["kp-bar-cover", "kp-now-cover"]) if (byId(id).getAttribute("src") !== cover) byId(id).src = cover;
    for (const id of ["kp-bar-title", "kp-now-title"]) byId(id).textContent = current.name;
    for (const id of ["kp-bar-artist", "kp-now-artist"]) byId(id).textContent = current.artist || `Pedida por ${current.requester}`;
    byId("kp-queue-link").href = `/queue/${voice.guildId}`;
    byId("kp-note").hidden = canControl();
    byId("kp-note").textContent = canControl() ? "" : state.access?.message || "";

    const update = (action, { enabled = canControl(), label, iconName, on } = {}) => {
      root.querySelectorAll(`[data-control="${action}"]`).forEach((button) => {
        button.disabled = !enabled;
        if (label) { button.title = label; button.setAttribute("aria-label", label); }
        if (iconName) button.firstElementChild.className = `fas ${iconName}`;
        if (on !== undefined) { button.classList.toggle("is-on", on); button.setAttribute("aria-pressed", String(on)); }
      });
    };
    update("toggle_pause", state.paused ? { label: "Continuar", iconName: "fa-play" } : { label: "Pausar", iconName: "fa-pause" });
    update("previous");
    update("skip", { enabled: canControl() || access() === "vote", label: canControl() ? "Próxima música" : "Votar para pular" });
    update("shuffle", { enabled: canControl() && state.songs.length > 2 });
    update("loop_cycle", { label: `Loop: ${LOOPS[state.repeatMode] || LOOPS[0]}`, on: state.repeatMode > 0 });
    update("toggle_autoplay", { label: `Fila infinita ${state.autoplay ? "ligada" : "desligada"}`, on: Boolean(state.autoplay) });

    byId("kp-queue-title").textContent = `Fila em ${voice.guildName}`;
    seek.max = String(current.duration || 1);
    seek.disabled = !canControl() || current.isStream || !current.duration;
    byId("kp-total").textContent = current.isStream ? "Ao vivo" : formatTime(current.duration);
    if (lyrics?.lines.length) for (const row of lyrics.rows || []) row.disabled = seek.disabled;
    const volume = byId("kp-volume");
    volume.disabled = !canControl();
    if (!changingVolume) { volume.value = String(state.volume); fill(volume); }

    const next = state.songs.slice(1, NEXT_SHOWN + 1);
    byId("kp-next").replaceChildren(...(next.length ? next.map((item, index) => {
      const button = element("button", "kp-track kp-track-main");
      button.type = "button";
      button.disabled = !canControl();
      button.setAttribute("aria-label", `Tocar agora: ${item.name}`);
      const text = element("span", "kp-track-text");
      text.append(element("b", "", item.name), element("small", "", item.artist || `Pedida por ${item.requester}`));
      button.append(image(item.cover), text, element("time", "", item.isStream ? "Ao vivo" : formatTime(item.duration)));
      button.addEventListener("click", () => control("play_index", button, { index: index + 1, key: item.key }));
      return button;
    }) : [element("p", "kp-empty", state.autoplay ? "O King está escolhendo as próximas." : "Nada na fila. Ligue a fila infinita para continuar tocando.")]));
    renderClock();
  };

  const control = (action, button, extra = {}) => withBusy(button, async () => {
    const { message } = await request(`/api/queue/${voice.guildId}/control`, { action, ...extra });
    if (action === "skip" && access() === "vote") notify(message, "info");
  });

  const seekTo = (seconds) => {
    clock = { positionMs: seconds * 1000, at: performance.now() };
    renderClock();
    control("seek_seconds", null, { seconds: Math.floor(seconds) });
  };

  /* ---------- Conexão ---------- */

  const applyState = (next) => {
    state = next;
    clock = { positionMs: Number(next.position) || 0, at: performance.now() };
    render();
  };
  const disconnect = () => {
    clearTimeout(retryTimer);
    source?.close();
    source = null;
  };
  const connect = () => {
    disconnect();
    if (!voice || document.hidden) return;
    source = new EventSource(`/api/queue/${voice.guildId}/events`);
    source.addEventListener("state", (event) => applyState(JSON.parse(event.data)));
    source.addEventListener("clock", (event) => { clock = { positionMs: JSON.parse(event.data).position, at: performance.now() }; });
    source.addEventListener("error", () => { if (source?.readyState === EventSource.CLOSED) retryTimer = setTimeout(connect, 5000); });
  };
  /** Reconectar ao trocar de canal também atualiza o que a pessoa pode controlar. */
  async function checkVoice() {
    let next;
    try { ({ voice: next } = await request("/api/player/voice")); } catch { return; }
    if (voice !== undefined && JSON.stringify(next) === JSON.stringify(voice)) return;
    voice = next;
    const place = voice
      ? `O King toca em ${voice.channelName}, de ${voice.guildName}`
      : "Entre em um canal de voz de um servidor com o King e escolha uma música.";
    root.querySelectorAll(".kp-voice").forEach((node) => { node.textContent = place; });
    if (voice) connect();
    else { disconnect(); applyState({ active: false, songs: [] }); }
    loadPlaylists();
  }

  /* ---------- Eventos ---------- */

  root.addEventListener("click", (event) => {
    const view = event.target.closest("[data-view]");
    if (view) return showView(view.dataset.view);
    const theme = event.target.closest("[data-theme-id]");
    if (theme) return openTheme(theme);
    if (event.target.closest("[data-new-playlist]")) return openNewSheet();
    const button = event.target.closest("[data-control]");
    return button ? control(button.dataset.control, button) : undefined;
  });
  byId("kp-back").addEventListener("click", () => showView(backView));
  document.addEventListener("keydown", (event) => { if (event.key === "Escape" && currentView === "lyrics") showView("now"); });
  byId("kp-now-save").addEventListener("click", () => song() && openSaveSheet({ id: song().key, title: song().name }));

  const searchForm = byId("kp-search");
  searchForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const query = byId("kp-query").value.trim();
    if (!query) return;
    byId("kp-query").blur();
    loadInto(byId("kp-results"), () => request(`/api/player/search?${new URLSearchParams({ q: query })}`), ({ tracks }) => showTracks(byId("kp-results"), tracks, "Não encontrei nada com esse nome."));
  });

  seek.addEventListener("input", () => { seeking = true; renderClock(); });
  seek.addEventListener("change", () => {
    seeking = false;
    seekTo(Number(seek.value));
  });
  const volume = byId("kp-volume");
  volume.addEventListener("input", () => { changingVolume = true; fill(volume); });
  volume.addEventListener("change", async () => {
    await control("set_volume", null, { volume: Number(volume.value) });
    changingVolume = false;
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return disconnect();
    connect();
    return checkVoice();
  });
  setInterval(() => { if (!document.hidden) checkVoice(); }, VOICE_CHECK_MS);
  setInterval(renderClock, 500);
  // O quiz abre o player com a música já buscada.
  const asked = new URLSearchParams(window.location.search).get("q")?.trim();
  showView(asked ? "search" : currentView);
  if (asked) {
    byId("kp-query").value = asked.slice(0, 200);
    searchForm.requestSubmit();
  }
  renderRecent();
  checkVoice();
})();
