/** King Player: navega, busca e toca no próprio navegador ou no canal de voz em que a pessoa está. */
(() => {
  const root = document.getElementById("kp");
  const byId = (id) => document.getElementById(id);
  const RECENT_KEY = "king-player-recentes";
  const MAX_RECENT = 12;
  const NEXT_SHOWN = 15;
  const VOICE_CHECK_MS = 10000;
  const LOOPS = ["desligado", "música", "fila"];

  let voice;
  const IDLE = { active: false, songs: [] };
  const OUTPUT_KEY = "king-player-saida";
  let state = IDLE;
  /** Últimos avisos do King no canal de voz, guardados enquanto a página toca no navegador. */
  let remote = { state: IDLE, clock: { positionMs: 0, at: performance.now() } };
  /** "web" toca no navegador, "voice" no canal de voz. */
  let output = "web";
  let clock = { positionMs: 0, at: performance.now() };
  let source = null;
  let retryTimer = null;
  let playlists = [];
  let searchSource = "deezer";
  let currentView = root.dataset.screen;
  let backView = "home";
  let openList = null;
  let seeking = false;
  let changingVolume = false;
  let loadToken = 0;

  const seek = byId("kp-seek");
  const seeks = [...root.querySelectorAll(".kp-seek-input")];
  const volumes = [...root.querySelectorAll(".kp-volume-input")];
  const setText = (selector, text) => root.querySelectorAll(selector).forEach((node) => { node.textContent = text; });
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

  /* ---------- Onde tocar ---------- */

  const web = window.createWebPlayer({
    container: byId("kp-video"), request, notify,
    onChange: (next) => { if (output === "web") applyState(next); },
  });
  const isWeb = () => output === "web";
  const readOutput = () => { try { return localStorage.getItem(OUTPUT_KEY); } catch { return null; } };
  const saveOutput = (value) => { try { localStorage.setItem(OUTPUT_KEY, value); } catch { /* navegação privada */ } };
  /** O canal de voz vale quando a pessoa está nele, a menos que ela tenha escolhido o navegador ou já esteja ouvindo aqui. */
  const pickOutput = () => {
    if (!voice || readOutput() === "web") return "web";
    return web.isActive() && isWeb() ? "web" : "voice";
  };
  const renderOutput = () => {
    root.classList.toggle("is-web", isWeb());
    root.querySelectorAll("[data-output]").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.output === output)));
    const where = isWeb()
      ? "A música toca aqui, sem precisar de um canal de voz."
      : `O King toca em ${voice.channelName}, de ${voice.guildName}`;
    root.querySelectorAll(".kp-voice").forEach((node) => { node.textContent = where; });
  };
  const setOutput = (next) => {
    output = next;
    renderOutput();
    if (isWeb()) return applyState(web.getState());
    web.pause();
    stopPreview();
    state = remote.state;
    clock = remote.clock;
    return render();
  };
  const chooseOutput = (next) => {
    if (next === output) return undefined;
    if (next === "voice" && !voice) return notify("Entre em um canal de voz de um servidor com o King. O canal aparece aqui em alguns segundos.", "info");
    saveOutput(next);
    return setOutput(next);
  };

  /* ---------- Tocar ---------- */

  const readRecent = () => {
    try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || []; } catch { return []; }
  };
  const addRecent = (track) => {
    try { localStorage.setItem(RECENT_KEY, JSON.stringify([track, ...readRecent().filter(({ id }) => id !== track.id)].slice(0, MAX_RECENT))); } catch { /* sem espaço ou navegação privada */ }
    renderRecent();
  };
  /* Prévia de 30 segundos no próprio navegador, para quem não está em um canal de voz ou quer conferir a música. */
  const preview = new Audio();
  preview.addEventListener("play", () => { if (isWeb()) web.pause(); });
  let previewId = null;
  const renderPreview = () => root.querySelectorAll("[data-preview]").forEach((button) => {
    const isOn = button.dataset.preview === previewId;
    button.classList.toggle("is-on", isOn);
    button.setAttribute("aria-pressed", String(isOn));
    button.firstElementChild.className = `fas ${isOn ? "fa-stop" : "fa-headphones"}`;
  });
  const stopPreview = () => { preview.pause(); previewId = null; renderPreview(); };
  const togglePreview = (track) => {
    if (previewId === track.id) return stopPreview();
    previewId = track.id;
    renderPreview();
    preview.src = `/api/player/preview/${encodeURIComponent(track.id)}`;
    return preview.play().catch((error) => {
      if (error.name === "AbortError") return;
      stopPreview();
      notify("Esta prévia não está disponível agora.", "error");
    });
  };
  preview.addEventListener("ended", stopPreview);

  /** Quem não pode trocar a música atual coloca na fila. */
  const playTrack = (track, button, now = !song() || canControl()) => withBusy(button, async () => {
    if (isWeb()) {
      stopPreview();
      const isQueued = Boolean(song()) && !now;
      web.play([track], now);
      addRecent({ id: track.id, title: track.title, artist: track.artist, cover: track.cover, duration: track.duration, hasPreview: Boolean(track.hasPreview) });
      return void (isQueued && notify(`Na fila: ${track.title}`, "success"));
    }
    const { message } = await request("/api/player/play", { id: track.id, now });
    stopPreview();
    addRecent({ id: track.id, title: track.title, artist: track.artist, cover: track.cover, duration: track.duration, hasPreview: Boolean(track.hasPreview) });
    notify(message, "success");
    checkVoice();
  });
  /** Playlist salva no King, ou playlist, álbum e artista do Deezer. */
  const playList = (list, button, now = !song() || canControl()) => withBusy(button, async () => {
    if (isWeb()) {
      const { collection, playlist } = await request(list.kind
        ? `/api/player/collection/${list.kind}/${list.id}`
        : `/api/player/playlist?${new URLSearchParams({ scope: list.scope, name: list.name })}`);
      const { tracks } = collection || playlist;
      if (!tracks.length) throw new Error("Esta playlist está vazia.");
      stopPreview();
      const isQueued = Boolean(song()) && !now;
      web.play(tracks, now);
      return void (isQueued && notify(`Na fila: ${count(tracks.length)}`, "success"));
    }
    const source = list.kind ? { collection: { kind: list.kind, id: list.id } } : { playlist: { scope: list.scope, name: list.name } };
    const { message } = await request("/api/player/play", { ...source, now });
    stopPreview();
    notify(message, "success");
    checkVoice();
  });

  /** As faixas do Deezer tocam com o código do YouTube, mas com o mesmo nome e artista. */
  const isCurrent = ({ id, title, artist }) => {
    const current = song();
    return Boolean(current) && (current.key === id || (current.name === title && current.artist === artist));
  };
  const shownTracks = new WeakMap();
  const createTrack = (track, { onRemove, number } = {}) => {
    const row = element("div", `kp-track${isCurrent(track) ? " is-current" : ""}`);
    shownTracks.set(row, track);
    const main = element("button", "kp-track-main");
    main.type = "button";
    main.setAttribute("aria-label", `Tocar ${track.title}${track.artist ? `, de ${track.artist}` : ""}`);
    const text = element("span", "kp-track-text");
    text.append(element("b", "", track.title), element("small", "", track.artist));
    if (number) main.append(element("span", "kp-number", String(number)));
    main.append(image(track.cover), text, element("time", "", track.isStream ? "Ao vivo" : formatTime(track.duration)));
    main.addEventListener("click", () => playTrack(track, main));
    row.append(main);

    const actions = [
      { name: "fa-plus", label: "Colocar na fila", run: (button) => playTrack(track, button, false) },
      onRemove
        ? { name: "fa-trash", label: "Remover da playlist", run: onRemove }
        : { name: "fa-folder-plus", label: "Salvar em uma playlist", run: () => openSaveSheet(track) },
    ];
    if (track.hasPreview) {
      const button = iconButton("fa-headphones", `Ouvir a prévia de ${track.title}`, () => togglePreview(track));
      button.dataset.preview = track.id;
      button.classList.add("is-wide");
      row.append(button);
      actions.unshift({ name: "fa-headphones", label: "Ouvir a prévia de 30 segundos", run: () => togglePreview(track) });
    }
    for (const { name, label, run } of actions.slice(-2)) {
      const button = iconButton(name, `${label}: ${track.title}`, (event) => run(event.currentTarget));
      button.classList.add("is-wide");
      row.append(button);
    }
    const more = iconButton("fa-ellipsis-v", `Opções de ${track.title}`, () => openTrackSheet(track, actions));
    more.classList.add("is-narrow");
    row.append(more);
    return row;
  };
  const showTracks = (container, tracks, empty, options) => {
    container.replaceChildren(...(tracks.length ? tracks.map((track, index) => createTrack(track, options?.(track, index))) : [element("p", "kp-empty", empty)]));
    renderPreview();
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

  /**
   * A capa tocada cresce e vira a da próxima tela. Sem suporte no navegador, a tela só aparece.
   * Tocar durante o movimento pula para o fim, para nada ficar esperando.
   */
  const morph = (from, to, change) => {
    const { top, bottom } = from?.getBoundingClientRect() || {};
    const isVisible = Boolean(from?.offsetWidth) && bottom > 0 && top < window.innerHeight;
    if (!document.startViewTransition || !isVisible || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return change();
    from.style.viewTransitionName = "kp-cover";
    const transition = document.startViewTransition(() => {
      from.style.viewTransitionName = "";
      change();
      to.style.viewTransitionName = "kp-cover";
    });
    const skip = () => transition.skipTransition();
    window.addEventListener("pointerdown", skip, { once: true, capture: true });
    transition.ready.catch(() => {});
    return transition.finished.finally(() => {
      to.style.viewTransitionName = "";
      window.removeEventListener("pointerdown", skip, { capture: true });
    });
  };
  const showView = (view) => {
    const [barCover, nowCover] = [byId("kp-bar-cover"), byId("kp-now-cover")];
    if (song() && view === "now" && currentView !== "now") return morph(barCover, nowCover, () => applyView(view));
    if (song() && view !== "now" && currentView === "now") return morph(nowCover, barCover, () => applyView(view));
    return applyView(view);
  };
  const applyView = (view) => {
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
    window.scrollTo({ top: 0, behavior: "instant" });
    if (view === "search") byId("kp-query").focus({ preventScroll: true });
    placeLyrics();
    renderBar();
    paint();
  };
  /** A barra só aparece onde a música atual não está na tela inteira. */
  const renderBar = () => { byId("kp-bar").hidden = !song() || currentView === "now"; };
  const openTracks = ({ title, meta = "", cover = null, isRound = false, from = null, actions = [] }) => {
    byId("kp-list-cover").src = cover || root.dataset.fallbackCover;
    byId("kp-list-cover").classList.toggle("is-round", isRound);
    byId("kp-list-title").textContent = title;
    byId("kp-list-meta").textContent = meta;
    byId("kp-list-actions").replaceChildren(...actions);
    morph(from, byId("kp-list-cover"), () => {
      applyView("tracks");
      byId("kp-main").focus({ preventScroll: true });
    });
  };
  const textButton = (className, name, label, onClick) => {
    const button = element("button", className);
    button.type = "button";
    button.append(icon(name), label);
    button.addEventListener("click", onClick);
    return button;
  };

  /** Playlist, álbum ou artista do Deezer. */
  const openCollection = (item, from = null) => {
    openTracks({ title: item.title, meta: item.subtitle, cover: item.cover, isRound: item.kind === "artist", from });
    return loadInto(byId("kp-list-tracks"), () => request(`/api/player/collection/${item.kind}/${item.id}`), ({ collection }) => {
      byId("kp-list-meta").textContent = [collection.subtitle, count(collection.tracks.length)].filter(Boolean).join(", ");
      byId("kp-list-actions").replaceChildren(
        textButton("k-btn is-main", "fa-play", "Tocar", (event) => playList(item, event.currentTarget)),
        textButton("k-btn", "fa-plus", "Pôr na fila", (event) => playList(item, event.currentTarget, false)),
      );
      showTracks(byId("kp-list-tracks"), collection.tracks, "", (_track, index) => ({ number: index + 1 }));
    });
  };

  /** A capa abre a lista e o botão sobre ela já toca. */
  const createItem = (item, { isCompact = false } = {}) => {
    const cell = element("div", `kp-item${isCompact ? " is-compact" : ""}${item.kind === "artist" ? " is-artist" : ""}`);
    const open = element("button", "kp-item-open");
    open.type = "button";
    const text = element("span", "kp-item-text");
    text.append(element("b", "", item.title));
    if (item.subtitle && !isCompact) text.append(element("small", "", item.subtitle));
    open.append(item.cover ? image(item.cover) : icon("fa-music"), text);
    open.addEventListener("click", () => (item.kind ? openCollection : openPlaylist)(item, open.querySelector("img")));
    cell.append(open);
    if (!isCompact) {
      const play = iconButton("fa-play", `Tocar ${item.title}`, (event) => playList(item, event.currentTarget));
      play.classList.add("kp-item-play");
      cell.append(play);
    }
    return cell;
  };
  const createShelf = (title, items, { className = "", isCompact = false } = {}) => {
    const shelf = element("div", "kp-shelf");
    const grid = element("div", `kp-grid k-cascade ${isCompact ? "is-compact" : className}`);
    grid.append(...items.map((item) => createItem(item, { isCompact })));
    shelf.append(element("h2", "", title), grid);
    return shelf;
  };
  const createChart = ({ id, tracks }) => {
    const chart = { kind: "playlist", id, title: "Top 100 Brasil", cover: tracks[0]?.cover, subtitle: "A parada do Deezer" };
    const box = element("div", "kp-chart");
    const lead = element("div", "kp-chart-lead");
    const text = element("div");
    text.append(element("h2", "", chart.title), element("p", "", `Em primeiro: ${tracks[0].title}, de ${tracks[0].artist}`));
    const actions = element("div", "kp-list-actions");
    actions.append(
      textButton("k-btn is-main", "fa-play", "Tocar", (event) => playList(chart, event.currentTarget)),
      textButton("k-btn", "fa-list-ol", "Ver a parada", () => openCollection(chart)),
    );
    text.append(actions);
    lead.append(image(tracks[0].cover?.replace("/250x250-", "/500x500-")), text);
    const list = element("div", "kp-tracks kp-chart-tracks k-cascade");
    showTracks(list, tracks, "", (_track, index) => ({ number: index + 1 }));
    box.append(lead, list);
    return box;
  };
  const loadHome = async () => {
    const box = byId("kp-home");
    showLoading(box);
    box.setAttribute("aria-busy", "true");
    try {
      const { home } = await request("/api/player/home");
      const [first, ...others] = home.shelves;
      box.replaceChildren(
        createChart(home.chart),
        ...(first ? [createShelf(first.title, first.items)] : []),
        ...(home.artists.length ? [createShelf("Artistas do momento", home.artists, { className: "is-artists" })] : []),
        ...others.map(({ title, items }, index) => createShelf(title, items, { isCompact: index === 0 })),
      );
      renderPreview();
    } catch {
      box.replaceChildren(element("p", "kp-empty", "O Deezer não respondeu agora. A busca continua funcionando."), textButton("k-btn", "fa-redo", "Tentar de novo", loadHome));
    } finally {
      box.removeAttribute("aria-busy");
    }
  };

  const openPlaylist = (list, from = null) => {
    const container = byId("kp-list-tracks");
    openTracks({ title: list.name, meta: list.scope === "servidor" ? "Playlist do servidor" : "", cover: list.cover, from });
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

  const renderPlaylists = () => {
    const items = playlists.map((list) => ({ ...list, title: list.name, subtitle: `${count(list.total)}${list.scope === "servidor" ? ", do servidor" : ""}` }));
    const empty = () => element("p", "kp-empty", "Você ainda não tem playlists. Crie uma e salve músicas nela.");
    byId("kp-cards").replaceChildren(...(items.length ? items.map((item) => createItem(item)) : [empty()]));
    byId("kp-cards").classList.toggle("is-empty", !items.length);
    byId("kp-library").replaceChildren(...(items.length ? items.map((item) => {
      const button = element("button", "kp-library-item");
      button.type = "button";
      const text = element("span", "kp-track-text");
      text.append(element("b", "", item.title), element("small", "", item.subtitle));
      button.append(image(item.cover), text);
      button.addEventListener("click", () => openPlaylist(item, button.querySelector("img")));
      return button;
    }) : [empty()]));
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
    byId("kp-sheet-submit").textContent = submitLabel || "";
    byId("kp-sheet-submit").hidden = !submitLabel;
    byId("kp-sheet-submit").className = `k-btn ${isDanger ? "is-danger" : "is-main"}`;
    sheetSubmit = onSubmit;
    sheet.showModal();
  };
  /** No celular as ações da música ficam em uma folha, para o nome dela caber na linha. */
  function openTrackSheet(track, actions) {
    openSheet({
      title: track.title, text: track.artist, needsName: false,
      options: actions.map(({ name, label, run }) => {
        const button = textButton("k-btn", name, label, () => { sheet.close(); run(null); });
        button.classList.add("is-action");
        return button;
      }),
    });
  }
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
    for (const input of seeks) { input.value = seek.value; fill(input); }
    const ratio = Number(seek.value) / (Number(seek.max) || 1);
    byId("kp-bar").style.setProperty("--played", `${ratio * 100}%`);
    setText(".kp-time", formatTime(seek.value));
    renderLine();
  };

  /* ---------- Cor da capa ---------- */

  const TINTS = ["--k-bg", "--k-1", "--k-2", "--k-line", "--k-muted", "--k-accent", "--k-on-accent"];
  let shownKey = null;
  let tint = null;
  /** A cor da capa vale só na música atual e na letra. O resto do site continua preto e azul. */
  const paint = () => {
    const style = document.documentElement.style;
    const active = tint && song() && ["now", "lyrics"].includes(currentView);
    if (!active) return TINTS.forEach((name) => style.removeProperty(name));
    const { hue, saturation } = tint;
    const hsl = (amount, light) => `hsl(${hue} ${Math.round(saturation * amount)}% ${light}%)`;
    // Em OKLCH, uma capa amarela e uma azul geram telas com o mesmo brilho e o mesmo contraste.
    const oklch = (chroma, light) => `oklch(from hsl(${hue} 100% 50%) ${light} ${(saturation * chroma).toFixed(3)} h)`;
    const tones = CSS.supports("color", "oklch(from red l c h)")
      ? [oklch(0.045, 0.17), oklch(0.05, 0.22), oklch(0.055, 0.28), oklch(0.055, 0.34), oklch(0.05, 0.77), oklch(0.15, 0.8), oklch(0.05, 0.18)]
      : [hsl(52, 7), hsl(42, 12), hsl(38, 18), hsl(34, 23), hsl(30, 72), hsl(100, 68), hsl(60, 8)];
    return TINTS.forEach((name, index) => style.setProperty(name, tones[index]));
  };
  const changeSong = async (current) => {
    shownKey = current.key;
    lyrics = null;
    if (isReadingLyrics()) loadLyrics();
    const data = await request(isWeb() ? `/api/player/color?${new URLSearchParams({ cover: current.cover || "" })}` : `/api/queue/${voice.guildId}/color`).catch(() => null);
    // A resposta pode chegar depois de outra troca de música.
    if (shownKey !== current.key) return;
    tint = data && (isWeb() || data.key === current.key) ? data.color : null;
    paint();
  };

  /* ---------- Letra ---------- */

  const FOLLOW_PAUSE_MS = 4000;
  let lyrics = null;
  let lyricsToken = 0;
  let scrolledAt = 0;
  /** "queue" ou "lyrics": o que aparece embaixo dos botões em Tocando. */
  let below = "queue";
  const isReadingLyrics = () => currentView === "lyrics" || (currentView === "now" && below === "lyrics");
  /** A mesma letra aparece embaixo dos botões ou na tela inteira. */
  function placeLyrics() {
    if (!isReadingLyrics()) return;
    byId(currentView === "lyrics" ? "kp-full-lyrics" : "kp-below-lyrics").append(byId("kp-lyrics"));
    if (lyrics) lyrics.index = -1;
    scrolledAt = 0;
    // A tela abre na letra: a capa que toca fica logo acima, e o cartão de cima já mostra a música.
    if (currentView === "lyrics" && isWeb()) byId("kp-full-lyrics").scrollIntoView({ block: "start", behavior: "instant" });
    loadLyrics();
    renderLine();
  }
  const showBelow = (next) => {
    below = next;
    root.querySelectorAll("[data-below]").forEach((button) => button.setAttribute("aria-selected", String(button.dataset.below === next)));
    byId("kp-below-queue").hidden = next !== "queue";
    byId("kp-below-lyrics").hidden = next !== "lyrics";
    byId("kp-expand").hidden = next !== "lyrics";
    placeLyrics();
  };
  async function loadLyrics() {
    const box = byId("kp-lyrics");
    if (lyrics?.key === shownKey) return;
    const token = ++lyricsToken;
    lyrics = { key: shownKey, lines: [], index: -1 };
    box.classList.remove("is-synced");
    box.replaceChildren(element("p", "", "Procurando a letra"));
    if (!song()) return box.replaceChildren(element("p", "", "Nada tocando agora."));
    try {
      const { name, artist, duration } = song();
      const data = await request(isWeb() ? `/api/player/lyrics?${new URLSearchParams({ title: name, artist, duration })}` : `/api/queue/${voice.guildId}/lyrics`);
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
    if (!isReadingLyrics() || !lyrics?.lines.length) return;
    const seconds = position();
    const index = lyrics.lines.findLastIndex(({ time }) => time <= seconds);
    if (index === lyrics.index) return;
    lyrics.rows.forEach((row) => row.classList.remove("is-on"));
    lyrics.index = index;
    lyrics.rows[index]?.classList.add("is-on");
    // Quem rolou para ler outra parte não é puxado de volta na hora.
    if (performance.now() - scrolledAt < FOLLOW_PAUSE_MS && scrolledAt) return;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const behavior = smooth ? "smooth" : "auto";
    const row = lyrics.rows[index] || lyrics.rows[0];
    if (currentView === "lyrics") return row.scrollIntoView({ block: window.matchMedia("(max-width: 1023px)").matches ? "start" : "center", behavior });
    // Embaixo dos botões só a caixa da letra rola, para a página não sair do lugar.
    const box = byId("kp-lyrics");
    box.scrollTo({ top: row.offsetTop - box.offsetTop - 24, behavior });
  }
  for (const name of ["wheel", "touchmove"]) window.addEventListener(name, () => { scrolledAt = performance.now(); }, { passive: true });

  /* ---------- Fila ---------- */

  let dragged = null;
  /** Quem arrasta pode soltar no lugar em que estava: aí nada muda. */
  const moveSong = (from, to, key) => {
    dragged = null;
    const index = state.songs[from]?.key === key ? from : -1;
    if (index < 1 || index === to || to < 1 || to >= state.songs.length) return renderQueue();
    const songs = [...state.songs];
    songs.splice(to, 0, ...songs.splice(index, 1));
    state = { ...state, songs };
    renderQueue();
    return control("move", null, { index, to, key });
  };
  const createHandle = (row, item, index) => {
    const handle = iconButton("fa-grip-lines", `Mover ${item.name}. Use as setas para cima e para baixo.`, () => {});
    handle.classList.add("kp-handle");
    handle.addEventListener("keydown", (event) => {
      const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
      const to = index + step;
      if (!step || to < 1 || to >= state.songs.length) return;
      event.preventDefault();
      moveSong(index, to, item.key);
      byId("kp-next").querySelectorAll(".kp-handle")[to - 1]?.focus();
    });
    handle.addEventListener("pointerdown", (event) => {
      if (event.button || dragged) return;
      event.preventDefault();
      const list = row.parentElement;
      dragged = row;
      row.classList.add("is-dragging");
      const move = ({ clientY }) => {
        const others = [...list.children].slice(1).filter((other) => other !== row);
        const before = others.find((other) => { const { top, height } = other.getBoundingClientRect(); return clientY < top + height / 2; });
        if ((before || null) !== row.nextElementSibling) list.insertBefore(row, before || null);
        if (clientY > window.innerHeight - 96) window.scrollBy({ top: 12, behavior: "instant" });
        else if (clientY < 96) window.scrollBy({ top: -12, behavior: "instant" });
      };
      // Na janela: a linha perde o ponteiro quando muda de lugar na página.
      const listeners = new AbortController();
      const drop = () => {
        listeners.abort();
        moveSong(index, [...list.children].indexOf(row), item.key);
      };
      window.addEventListener("pointermove", move, { signal: listeners.signal });
      window.addEventListener("pointerup", drop, { signal: listeners.signal });
      window.addEventListener("pointercancel", drop, { signal: listeners.signal });
    });
    return handle;
  };
  /** A música atual abre a lista, com as barrinhas sobre a capa. */
  function renderQueue() {
    const rows = state.songs.slice(0, NEXT_SHOWN + 1).map((item, index) => {
      const row = element("div", `kp-track${index ? "" : " is-now"}`);
      const main = element("button", "kp-track-main");
      main.type = "button";
      main.disabled = !index || !canControl();
      if (index) main.setAttribute("aria-label", `Tocar agora: ${item.name}`);
      const cover = element("span", "kp-cover");
      cover.append(image(item.cover));
      if (!index) cover.append(element("span", "kp-eq"));
      const text = element("span", "kp-track-text");
      text.append(element("b", "", item.name), element("small", "", `${item.artist || `Pedida por ${item.requester}`}, ${item.isStream ? "ao vivo" : formatTime(item.duration)}`));
      main.append(cover, text);
      main.addEventListener("click", () => control("play_index", main, { index, key: item.key }));
      row.append(main);
      if (index && canControl() && state.songs.length > 2) row.append(createHandle(row, item, index));
      return row;
    });
    if (rows.length === 1) rows.push(element("p", "kp-empty", state.autoplay ? "O King está escolhendo as próximas." : "Nada na fila. Ligue a fila infinita para continuar tocando."));
    byId("kp-next").replaceChildren(...rows);
  }

  const render = () => {
    const current = song();
    renderBar();
    root.classList.toggle("is-empty", !current);
    byId("kp-now-song").hidden = !current;
    byId("kp-now-empty").hidden = Boolean(current);
    root.querySelectorAll(".kp-track").forEach((row) => { if (shownTracks.has(row)) row.classList.toggle("is-current", isCurrent(shownTracks.get(row))); });
    if (!current) {
      shownKey = null;
      tint = null;
      paint();
      if (currentView === "lyrics") showView("now");
      return;
    }
    if (current.key !== shownKey) changeSong(current);

    const cover = current.cover || root.dataset.fallbackCover;
    const covers = { "kp-bar-cover": cover, "kp-now-cover": cover.replace(/(dzcdn\.net\/.*)\/500x500-/, "$1/1000x1000-"), "kp-blur-cover": cover };
    for (const [id, src] of Object.entries(covers)) if (byId(id).getAttribute("src") !== src) byId(id).src = src;
    for (const id of ["kp-bar-title", "kp-now-title"]) byId(id).textContent = current.name;
    for (const id of ["kp-bar-artist", "kp-now-artist"]) byId(id).textContent = current.artist || `Pedida por ${current.requester}`;
    byId("kp-queue-link").hidden = isWeb();
    if (!isWeb()) byId("kp-queue-link").href = `/queue/${voice.guildId}`;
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

    byId("kp-queue-title").textContent = isWeb() ? (state.autoplay ? `Mix de ${current.name}` : "A seguir") : `Fila em ${voice.guildName}`;
    for (const input of seeks) {
      input.max = String(current.duration || 1);
      input.disabled = !canControl() || current.isStream || !current.duration;
    }
    setText(".kp-total", current.isStream ? "Ao vivo" : formatTime(current.duration));
    if (lyrics?.lines.length) for (const row of lyrics.rows || []) row.disabled = seek.disabled;
    for (const volume of volumes) {
      volume.disabled = !canControl();
      volume.max = isWeb() ? "100" : "150";
      if (!changingVolume) { volume.value = String(state.volume); fill(volume); }
    }

    root.classList.toggle("is-paused", Boolean(state.paused));
    if (!dragged) renderQueue();
    renderClock();
  };

  /** O botão muda na hora. Se o servidor recusar, volta ao que era. */
  const EXPECTED = {
    toggle_pause: () => ({ paused: !state.paused }),
    loop_cycle: () => ({ repeatMode: state.repeatMode === 2 ? 0 : state.repeatMode + 1 }),
    toggle_autoplay: () => ({ autoplay: !state.autoplay }),
  };
  const setExpected = (next) => {
    clock = { positionMs: position() * 1000, at: performance.now() };
    state = next;
    render();
  };
  const control = (action, button, extra = {}) => withBusy(button, async () => {
    if (isWeb()) return void web.control(action, extra);
    const before = state;
    const expected = EXPECTED[action]?.();
    if (expected) setExpected({ ...state, ...expected });
    const guess = state;
    const { message } = await request(`/api/queue/${voice.guildId}/control`, { action, ...extra }).catch((error) => {
      // Um estado que chegou do servidor nesse meio-tempo vale mais do que o anterior.
      if (expected && state === guess) setExpected(before);
      throw error;
    });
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
    const receive = (next, positionMs) => {
      remote = { state: next, clock: { positionMs: Number(positionMs) || 0, at: performance.now() } };
      if (isWeb()) return;
      ({ state, clock } = remote);
    };
    source.addEventListener("state", (event) => {
      const next = JSON.parse(event.data);
      receive(next, next.position);
      if (!isWeb()) render();
    });
    source.addEventListener("clock", (event) => receive(remote.state, JSON.parse(event.data).position));
    source.addEventListener("error", () => { if (source?.readyState === EventSource.CLOSED) retryTimer = setTimeout(connect, 5000); });
  };
  /** Reconectar ao trocar de canal também atualiza o que a pessoa pode controlar. */
  async function checkVoice() {
    let next;
    try { ({ voice: next } = await request("/api/player/voice")); } catch { return; }
    if (voice !== undefined && JSON.stringify(next) === JSON.stringify(voice)) return;
    voice = next;
    disconnect();
    remote = { state: IDLE, clock: { positionMs: 0, at: performance.now() } };
    setOutput(pickOutput());
    connect();
    loadPlaylists();
  }

  /* ---------- Eventos ---------- */

  root.addEventListener("click", (event) => {
    const view = event.target.closest("[data-view]");
    if (view) return showView(view.dataset.view);
    const where = event.target.closest("[data-output]");
    if (where) return chooseOutput(where.dataset.output);
    const tab = event.target.closest("[data-below]");
    if (tab) return showBelow(tab.dataset.below);
    const chosen = event.target.closest("[data-source]");
    if (chosen) {
      searchSource = chosen.dataset.source;
      root.querySelectorAll("[data-source]").forEach((button) => button.setAttribute("aria-pressed", String(button === chosen)));
      return byId("kp-query").value.trim() ? searchForm.requestSubmit() : byId("kp-query").focus();
    }
    if (event.target.closest("[data-new-playlist]")) return openNewSheet();
    const button = event.target.closest("[data-control]");
    return button ? control(button.dataset.control, button) : undefined;
  });
  byId("kp-back").addEventListener("click", () => showView(backView));
  document.addEventListener("keydown", (event) => { if (event.key === "Escape" && currentView === "lyrics") showView("now"); });
  /** O link abre o player já com a música buscada. */
  byId("kp-share").addEventListener("click", async () => {
    const current = song();
    if (!current) return;
    const name = [current.name, current.artist].filter(Boolean).join(" ");
    const url = `${window.location.origin}/player?${new URLSearchParams({ q: name })}`;
    try {
      if (navigator.share) return void await navigator.share({ title: current.name, text: `${current.name}, de ${current.artist || "artista desconhecido"}`, url });
      await navigator.clipboard.writeText(url);
      notify("Link da música copiado.", "success");
    } catch (error) {
      if (error.name !== "AbortError") notify("Não consegui compartilhar agora.", "error");
    }
  });
  byId("kp-more").addEventListener("click", () => {
    const current = song();
    if (!current) return;
    const track = { id: current.key, title: current.name, artist: current.artist };
    openTrackSheet(track, [
      { name: "fa-folder-plus", label: "Salvar em uma playlist", run: () => openSaveSheet(track) },
      { name: "fa-quote-right", label: "Ver a letra", run: () => showView("lyrics") },
      ...(current.artist ? [{ name: "fa-user", label: `Mais de ${current.artist}`, run: () => {
        showView("search");
        byId("kp-query").value = current.artist;
        searchForm.requestSubmit();
      } }] : []),
    ]);
  });
  byId("kp-now-save").addEventListener("click", () => song() && openSaveSheet({ id: song().key, title: song().name }));

  const searchForm = byId("kp-search");
  /* Sugestões enquanto digita: setas escolhem, Enter abre, Esc fecha. */
  const query = byId("kp-query");
  const suggestions = byId("kp-suggestions");
  let suggested = [];
  let chosenIndex = -1;
  let suggestTimer = null;
  let suggestToken = 0;
  const closeSuggestions = () => {
    clearTimeout(suggestTimer);
    suggestToken += 1;
    suggestions.hidden = true;
    chosenIndex = -1;
    query.setAttribute("aria-expanded", "false");
    query.removeAttribute("aria-activedescendant");
  };
  const choose = (index) => {
    chosenIndex = index;
    [...suggestions.children].forEach((row, position) => row.setAttribute("aria-selected", String(position === index)));
    if (index < 0) return query.removeAttribute("aria-activedescendant");
    suggestions.children[index].scrollIntoView({ block: "nearest" });
    return query.setAttribute("aria-activedescendant", suggestions.children[index].id);
  };
  const openSuggestion = (item) => {
    closeSuggestions();
    query.blur();
    if (item.kind === "artist") return openCollection({ ...item, subtitle: "" });
    query.value = `${item.title} ${item.artist}`;
    return searchForm.requestSubmit();
  };
  const suggest = async () => {
    const value = query.value.trim();
    if (searchSource !== "deezer" || value.length < 2 || /^https?:/i.test(value)) return closeSuggestions();
    const token = ++suggestToken;
    const { items } = await request(`/api/player/suggest?${new URLSearchParams({ q: value })}`).catch(() => ({ items: [] }));
    if (token !== suggestToken || document.activeElement !== query) return undefined;
    if (!items.length) return closeSuggestions();
    suggested = items;
    suggestions.replaceChildren(...items.map((item, index) => {
      const row = element("li", item.kind === "artist" ? "is-artist" : "");
      row.id = `kp-suggestion-${index}`;
      row.setAttribute("role", "option");
      const text = element("span", "kp-track-text");
      text.append(element("b", "", item.title), element("small", "", item.kind === "artist" ? "Artista" : item.artist));
      row.append(image(item.cover), text);
      // O campo perderia o foco antes do clique, e a lista fecharia.
      row.addEventListener("mousedown", (event) => event.preventDefault());
      row.addEventListener("click", () => openSuggestion(item));
      return row;
    }));
    suggestions.hidden = false;
    query.setAttribute("aria-expanded", "true");
    return choose(-1);
  };
  query.addEventListener("input", () => { clearTimeout(suggestTimer); suggestTimer = setTimeout(suggest, 280); });
  query.addEventListener("blur", closeSuggestions);
  query.addEventListener("keydown", (event) => {
    if (suggestions.hidden) return;
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step) {
      event.preventDefault();
      const total = suggested.length + 1;
      choose(((chosenIndex + 1 + step + total) % total) - 1);
    } else if (event.key === "Enter" && chosenIndex >= 0) {
      event.preventDefault();
      openSuggestion(suggested[chosenIndex]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      closeSuggestions();
    }
  });
  searchForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const wanted = query.value.trim();
    if (!wanted) return;
    closeSuggestions();
    query.blur();
    const results = byId("kp-results");
    loadInto(results, () => request(`/api/player/search?${new URLSearchParams({ q: wanted, source: searchSource })}`), ({ tracks, artists, albums }) => {
      const list = element("div", "kp-tracks k-cascade");
      showTracks(list, tracks, "Não encontrei nada com esse nome.");
      const songs = element("div", "kp-shelf");
      songs.append(element("h2", "", "Músicas"), list);
      results.replaceChildren(
        ...(artists.length ? [createShelf("Artistas", artists, { className: "is-artists" })] : []),
        songs,
        ...(albums.length ? [createShelf("Álbuns", albums)] : []),
      );
      renderPreview();
    });
  });

  for (const input of seeks) {
    input.addEventListener("input", () => { seeking = true; seek.value = input.value; renderClock(); });
    input.addEventListener("change", () => { seeking = false; seekTo(Number(input.value)); });
  }
  for (const input of volumes) {
    input.addEventListener("input", () => { changingVolume = true; for (const volume of volumes) { volume.value = input.value; fill(volume); } });
    input.addEventListener("change", async () => {
      await control("set_volume", null, { volume: Number(input.value) });
      changingVolume = false;
    });
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return disconnect();
    connect();
    return checkVoice();
  });
  setInterval(() => { if (!document.hidden) checkVoice(); }, VOICE_CHECK_MS);
  setInterval(() => {
    // O relógio do YouTube é a medida certa: ele para sozinho quando a internet falha.
    if (isWeb() && song()) clock = { positionMs: web.position() * 1000, at: performance.now() };
    renderClock();
  }, 500);
  // O quiz abre o player com a música já buscada.
  const asked = new URLSearchParams(window.location.search).get("q")?.trim();
  showView(asked ? "search" : currentView);
  if (asked) {
    byId("kp-query").value = asked.slice(0, 200);
    searchForm.requestSubmit();
  }
  renderRecent();
  loadHome();
  checkVoice();
})();
