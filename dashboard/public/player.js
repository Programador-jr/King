/* Player ao vivo: desenha a página a partir do estado enviado pelo servidor (Server-Sent Events). */
(() => {
  const root = document.getElementById("queue");
  if (!root) return;
  const guildId = root.dataset.guildId;
  const byId = (id) => document.getElementById(id);
  const alertContainerEl = byId("queue-alert-container");
  const listEl = byId("wholequeue");
  const progressEl = byId("player-progress");
  const volumeEl = byId("player-volume");
  const LOOP_LABELS = ["desligado", "música", "fila"];

  let state = null;
  let renderedList = "";
  let clock = { positionMs: 0, at: performance.now() };
  let seekTarget = null;
  let volumeBusy = false;
  let drag = null;
  let activePanel = "queue";
  let lyricsToken = 0;
  let cachedLyricsSongKey = "";
  let feedbackTimer = null;
  let activeAlertEl = null;
  let activeAlertInstance = null;

  const currentSong = () => state?.songs?.[0] || null;
  const canControl = () => state?.access?.level === "full";
  const canSkip = () => canControl() || state?.access?.level === "vote";
  const canSeek = () => canControl() && Number(currentSong()?.duration) > 0 && !currentSong().isStream;
  const getCurrentSongKey = () => currentSong()?.key || "";

  const formatClock = (seconds) => {
    const safe = Math.max(0, Number(seconds) || 0);
    const h = Math.floor(safe / 3600);
    const m = Math.floor((safe % 3600) / 60);
    const s = Math.floor(safe % 60);

    if (h > 0) {
      return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
    }

    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  const setFeedback = (message, type = "info", autoHide = true) => {
    if (!alertContainerEl) return;

    if (feedbackTimer) {
      clearTimeout(feedbackTimer);
      feedbackTimer = null;
    }

    if (activeAlertInstance && window.bootstrap?.Alert) {
      try {
        activeAlertInstance.close();
      } catch (err) {}
    }

    if (activeAlertEl && activeAlertEl.isConnected) {
      activeAlertEl.remove();
    }

    activeAlertEl = null;
    activeAlertInstance = null;

    if (!message) return;

    const tone = type === "success" ? "success" : type === "error" ? "error" : "info";
    const meta =
      tone === "success"
        ? { title: "Sucesso", icon: "fa-check-circle" }
        : tone === "error"
          ? { title: "Erro", icon: "fa-exclamation-triangle" }
          : { title: "Player", icon: "fa-info-circle" };

    const alertEl = document.createElement("div");
    alertEl.className = `alert alert-dismissible fade show queue-alert queue-alert-${tone}`;
    alertEl.setAttribute("role", "alert");

    const contentEl = document.createElement("div");
    contentEl.className = "queue-alert-content";

    const iconEl = document.createElement("i");
    iconEl.className = `fas ${meta.icon} queue-alert-icon`;

    const textWrapEl = document.createElement("div");
    textWrapEl.className = "queue-alert-text";

    const titleEl = document.createElement("strong");
    titleEl.className = "queue-alert-title";
    titleEl.textContent = meta.title;

    const bodyEl = document.createElement("span");
    bodyEl.textContent = String(message || "");

    textWrapEl.appendChild(titleEl);
    textWrapEl.appendChild(bodyEl);
    contentEl.appendChild(iconEl);
    contentEl.appendChild(textWrapEl);

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn-close btn-close-white";
    closeBtn.setAttribute("data-bs-dismiss", "alert");
    closeBtn.setAttribute("aria-label", "Fechar");

    alertEl.appendChild(contentEl);
    alertEl.appendChild(closeBtn);
    alertContainerEl.appendChild(alertEl);
    activeAlertEl = alertEl;

    if (window.bootstrap?.Alert) {
      activeAlertInstance = new window.bootstrap.Alert(alertEl);
      alertEl.addEventListener("closed.bs.alert", () => {
        if (activeAlertEl === alertEl) {
          activeAlertEl = null;
          activeAlertInstance = null;
        }
      }, { once: true });
    }

    if (!autoHide) return;

    feedbackTimer = setTimeout(() => {
      if (!alertEl.isConnected) {
        feedbackTimer = null;
        return;
      }

      if (window.bootstrap?.Alert) {
        if (activeAlertEl === alertEl && activeAlertInstance) {
          activeAlertInstance.close();
        } else {
          const instance = new window.bootstrap.Alert(alertEl);
          instance.close();
        }
      } else {
        alertEl.classList.remove("show");
        setTimeout(() => {
          if (alertEl.isConnected) alertEl.remove();
        }, 180);
      }

      if (activeAlertEl === alertEl) {
        activeAlertEl = null;
        activeAlertInstance = null;
      }

      feedbackTimer = null;
    }, 3000);
  };

  const setPanel = (panel) => {
    activePanel = panel === "lyrics" ? "lyrics" : "queue";

    document.querySelectorAll("[data-panel-tab]").forEach((btn) => {
      const selected = btn.getAttribute("data-panel-tab") === activePanel;
      btn.classList.toggle("is-active", selected);
      btn.setAttribute("aria-selected", selected ? "true" : "false");
    });

    const queuePanel = document.getElementById("ym-panel-queue");
    const lyricsPanel = document.getElementById("ym-panel-lyrics");

    if (queuePanel) {
      queuePanel.classList.toggle("is-active", activePanel === "queue");
      queuePanel.setAttribute("aria-hidden", activePanel === "queue" ? "false" : "true");
    }

    if (lyricsPanel) {
      lyricsPanel.classList.toggle("is-active", activePanel === "lyrics");
      lyricsPanel.setAttribute("aria-hidden", activePanel === "lyrics" ? "false" : "true");
    }
  };

  const setLyricsState = ({ source = "-", meta = "", text = "", isError = false, isLoading = false } = {}) => {
    const sourceEl = document.getElementById("lyrics-source");
    const metaEl = document.getElementById("lyrics-song-meta");
    const contentEl = document.getElementById("lyrics-content");

    if (sourceEl) sourceEl.textContent = `Fonte: ${source}`;

    if (metaEl) {
      metaEl.textContent = meta || "";
      metaEl.classList.toggle("is-error", Boolean(isError));
    }

    if (contentEl) {
      contentEl.innerHTML = isLoading ? '<div class="skeleton sk-line"></div>'.repeat(8) : "";
      contentEl.setAttribute("aria-busy", String(isLoading));
      if (isLoading) return;
      const pre = document.createElement("pre");
      pre.className = text ? "lyrics-pre" : "lyrics-placeholder";
      pre.textContent = text || "Não foi possível carregar a letra.";
      contentEl.appendChild(pre);
    }
  };

  const loadLyrics = async (force = false) => {
    if (!guildId) return;

    const songKey = getCurrentSongKey();
    if (!songKey) {
      setLyricsState({ source: "-", meta: "Nenhuma música tocando.", text: "" });
      cachedLyricsSongKey = "";
      return;
    }

    if (!force && cachedLyricsSongKey === songKey) return;

    const token = ++lyricsToken;
    // Marcada já no início, para as atualizações do player não repetirem a busca.
    cachedLyricsSongKey = songKey;
    setLyricsState({
      source: "-",
      meta: "Buscando letra da música atual...",
      isLoading: true
    });

    try {
      const response = await fetch(`/api/queue/${guildId}/lyrics`, {
        headers: { Accept: "application/json" }
      });

      const data = await response.json().catch(() => ({}));
      if (token !== lyricsToken) return;

      if (!response.ok || !data.ok) {
        const title = data?.song?.title ? `Música: ${data.song.title}` : "";
        const artist = data?.song?.artist ? `Artista: ${data.song.artist}` : "";
        const meta =
          [title, artist].filter(Boolean).join(" | ") ||
          data.message ||
          "Letra não encontrada.";

        setLyricsState({
          source: "-",
          meta,
          text: data.message || "Não encontrei letra para esta música.",
          isError: true
        });
        return;
      }

      const title = data?.song?.title ? `Música: ${data.song.title}` : "";
      const artist = data?.song?.artist ? `Artista: ${data.song.artist}` : "";

      setLyricsState({
        source: data?.song?.source || "desconhecida",
        meta: [title, artist].filter(Boolean).join(" | "),
        text: data.lyrics || "",
        isError: false
      });
    } catch (err) {
      if (token !== lyricsToken) return;

      setLyricsState({
        source: "-",
        meta: "Falha ao carregar letra.",
        text: "Erro de conexão ao buscar a letra.",
        isError: true
      });
    }
  };

  const runQueueAction = async (action, extra = {}) => {
    try {
      const response = await fetch(`/api/queue/${guildId}/control`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...extra })
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 401 && data.login) {
        window.location.href = data.login;
        return false;
      }
      const ok = response.ok && data.ok;
      setFeedback(data.message || (ok ? "Ação executada." : "Falha ao executar a ação."), ok ? "success" : "error");
      return ok;
    } catch (err) {
      setFeedback("Erro de conexão ao controlar a fila.", "error");
      return false;
    }
  };

  /* ---------- Relógio e barra de progresso ---------- */

  const livePositionSeconds = () => {
    const elapsed = state?.paused ? 0 : performance.now() - clock.at;
    const total = Number(currentSong()?.duration) || 0;
    const seconds = (clock.positionMs + elapsed) / 1000;
    return total > 0 ? Math.min(total, seconds) : seconds;
  };

  const renderClock = () => {
    const song = currentSong();
    if (!song) return;
    const total = Number(song.duration) || 0;
    const seconds = seekTarget ?? livePositionSeconds();
    byId("player-progress-fill").style.width = total > 0 ? `${(seconds / total) * 100}%` : "0%";
    const text = formatClock(seconds);
    const label = byId("queue-current-time");
    // Só mexe no DOM quando o segundo muda.
    if (label.textContent === text) return;
    label.textContent = text;
    progressEl.setAttribute("aria-valuenow", String(Math.floor(seconds)));
    progressEl.setAttribute("aria-valuetext", text);
  };

  const seekTo = async (seconds) => {
    const target = Math.max(0, Math.min(Number(currentSong().duration) - 1, Math.floor(seconds)));
    const previous = clock;
    clock = { positionMs: target * 1000, at: performance.now() };
    if (!await runQueueAction("seek_seconds", { seconds: target })) clock = previous;
  };

  const secondsAt = (clientX) => {
    const rect = progressEl.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) * Number(currentSong()?.duration || 0);
  };

  const endSeek = (commit) => {
    if (seekTarget === null) return;
    const target = seekTarget;
    seekTarget = null;
    progressEl.classList.remove("is-dragging");
    if (commit && canSeek()) seekTo(target);
  };

  progressEl.addEventListener("pointerdown", (event) => {
    if (!canSeek() || event.button !== 0) return;
    event.preventDefault();
    progressEl.setPointerCapture(event.pointerId);
    progressEl.classList.add("is-dragging");
    seekTarget = secondsAt(event.clientX);
  });
  progressEl.addEventListener("pointermove", (event) => {
    if (seekTarget !== null) seekTarget = secondsAt(event.clientX);
  });
  progressEl.addEventListener("pointerup", () => endSeek(true));
  progressEl.addEventListener("pointercancel", () => endSeek(false));
  progressEl.addEventListener("keydown", (event) => {
    const step = { ArrowLeft: -10, ArrowRight: 10 }[event.key];
    if (!step || !canSeek()) return;
    event.preventDefault();
    seekTo(livePositionSeconds() + step);
  });

  /* ---------- Volume ---------- */

  const renderVolume = (volume) => {
    byId("player-volume-value").textContent = `${volume}%`;
    byId("player-volume-icon").className = `fas ${volume === 0 ? "fa-volume-mute" : volume < 50 ? "fa-volume-down" : "fa-volume-up"}`;
  };
  volumeEl.addEventListener("input", () => {
    volumeBusy = true;
    renderVolume(Number(volumeEl.value));
  });
  volumeEl.addEventListener("change", async () => {
    await runQueueAction("set_volume", { volume: Number(volumeEl.value) });
    volumeBusy = false;
    volumeEl.value = String(state?.volume ?? volumeEl.value);
    renderVolume(Number(volumeEl.value));
  });

  /* ---------- Fila ---------- */

  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  const createRow = (song, index) => {
    const row = element("div", `queue-track${index === 0 ? " is-active" : ""}`);
    row.dataset.index = String(index);

    const handle = element("button", "queue-track-handle");
    handle.type = "button";
    handle.append(element("i", index === 0 ? "fas fa-volume-up" : "fas fa-grip-vertical"));
    handle.disabled = index === 0 || !canControl();
    handle.setAttribute("aria-label", index === 0 ? "Tocando agora" : `Mover ${song.name}. Arraste ou use as setas para cima e para baixo.`);

    const cover = element("div", "queue-track-cover");
    const image = element("img");
    image.src = song.cover || root.dataset.fallbackCover;
    image.alt = "";
    image.loading = "lazy";
    cover.append(image);

    const main = element("div", "queue-track-main");
    const title = element("div", "queue-track-title");
    title.append(element("span", "queue-track-index", `${index + 1}.`), element("span", "", song.name));
    const meta = element("div", "queue-track-meta");
    meta.append(element("span", "", [song.artist, `por ${song.requester}`].filter(Boolean).join(", ")), element("span", "", song.isStream ? "Ao vivo" : formatClock(song.duration)));
    main.append(title, meta);

    const jump = element("button", "queue-track-action", index === 0 ? "Tocando" : "Tocar agora");
    jump.type = "button";
    jump.dataset.jump = "";
    jump.disabled = !canControl();
    jump.setAttribute("aria-label", index === 0 ? `Reiniciar ${song.name}` : `Tocar agora: ${song.name}`);

    row.append(handle, cover, main, jump);
    return row;
  };

  const renderList = (force = false) => {
    // Redesenhar no meio de um arraste soltaria a música da mão da pessoa.
    if (drag) return;
    const signature = JSON.stringify([state.songs, canControl()]);
    if (!force && signature === renderedList) return;
    renderedList = signature;
    const focused = document.activeElement?.closest?.(".queue-track");
    const focusIndex = focused && listEl.contains(focused) ? focused.dataset.index : null;
    const focusHandle = document.activeElement?.classList.contains("queue-track-handle");
    listEl.replaceChildren(...state.songs.map(createRow));
    if (focusIndex === null) return;
    listEl.querySelector(`[data-index="${focusIndex}"] ${focusHandle ? ".queue-track-handle" : "[data-jump]"}`)?.focus({ preventScroll: true });
  };

  const moveTrack = async (from, to) => {
    if (from === to || to < 1 || to >= state.songs.length) return renderList(true);
    const before = state.songs;
    const songs = [...before];
    const [song] = songs.splice(from, 1);
    songs.splice(to, 0, song);
    // Mostra o resultado na hora e volta atrás se o servidor recusar.
    state = { ...state, songs };
    renderList(true);
    const ok = await runQueueAction("move", { index: from, to, key: song.key });
    if (!ok && state.songs === songs) {
      state = { ...state, songs: before };
      renderList(true);
    }
    return undefined;
  };

  const positionDraggedRow = (clientY) => {
    const rows = [...listEl.querySelectorAll(".queue-track:not(.is-dragging)")].slice(1);
    const next = rows.find((row) => {
      const rect = row.getBoundingClientRect();
      return clientY < rect.top + rect.height / 2;
    });
    if (next) {
      if (drag.row.nextElementSibling !== next) listEl.insertBefore(drag.row, next);
    } else if (listEl.lastElementChild !== drag.row) {
      listEl.append(drag.row);
    }
  };

  const dragFrame = () => {
    if (!drag) return;
    const rect = listEl.getBoundingClientRect();
    const edge = 48;
    if (drag.y < rect.top + edge) listEl.scrollTop -= 8;
    else if (drag.y > rect.bottom - edge) listEl.scrollTop += 8;
    positionDraggedRow(drag.y);
    requestAnimationFrame(dragFrame);
  };

  const endDrag = (commit) => {
    if (!drag) return;
    const { row, from } = drag;
    drag = null;
    row.classList.remove("is-dragging");
    const to = [...listEl.children].indexOf(row);
    // Se a fila mudou durante o arraste, a chave enviada faz o servidor recusar a troca errada.
    if (commit && canControl()) moveTrack(from, to);
    else renderList(true);
  };

  // Mover a linha no DOM solta a captura do ponteiro, por isso os eventos ficam no documento.
  listEl.addEventListener("pointerdown", (event) => {
    const handle = event.target.closest(".queue-track-handle");
    if (!handle || handle.disabled || event.button !== 0) return;
    event.preventDefault();
    handle.focus({ preventScroll: true });
    const row = handle.closest(".queue-track");
    drag = { row, from: Number(row.dataset.index), pointerId: event.pointerId, y: event.clientY };
    row.classList.add("is-dragging");
    requestAnimationFrame(dragFrame);
  });
  document.addEventListener("pointermove", (event) => {
    if (drag?.pointerId === event.pointerId) drag.y = event.clientY;
  });
  document.addEventListener("pointerup", (event) => {
    if (drag?.pointerId !== event.pointerId) return;
    positionDraggedRow(event.clientY);
    endDrag(true);
  });
  document.addEventListener("pointercancel", (event) => {
    if (drag?.pointerId === event.pointerId) endDrag(false);
  });

  listEl.addEventListener("keydown", (event) => {
    if (event.key === "Escape") return endDrag(false);
    const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
    const handle = event.target.closest(".queue-track-handle");
    if (!step || !handle || handle.disabled || drag) return undefined;
    event.preventDefault();
    const from = Number(handle.closest(".queue-track").dataset.index);
    const to = from + step;
    if (to < 1 || to >= state.songs.length) return undefined;
    moveTrack(from, to);
    return listEl.querySelector(`[data-index="${to}"] .queue-track-handle`)?.focus();
  });

  /* ---------- Página ---------- */

  const renderAccess = () => {
    const { level = "login", message = "" } = state.access || {};
    const note = byId("player-access-note");
    note.hidden = level === "full";
    note.textContent = message;
    if (level === "login") {
      const link = element("a", "", "Entrar com o Discord");
      link.href = `/login?redirect=${encodeURIComponent(`/queue/${guildId}`)}`;
      note.append(" ", link);
    }
  };

  const render = () => {
    const song = currentSong();
    const active = Boolean(state?.active && song);
    byId("player-head").hidden = !active;
    byId("player-shell").hidden = !active;
    byId("player-empty").hidden = active;
    if (!active) {
      if (drag) endDrag(false);
      cachedLyricsSongKey = "";
      return;
    }

    const cover = song.cover || root.dataset.fallbackCover;
    if (byId("player-cover").getAttribute("src") !== cover) byId("player-cover").src = cover;
    byId("player-title").textContent = song.name;
    byId("player-requester").textContent = song.requester;
    byId("player-artist").textContent = song.artist || "";
    byId("player-artist").hidden = !song.artist;
    byId("player-status").textContent = `${state.paused ? "Pausada" : "Tocando agora"}${state.autoplay ? ", fila infinita ligada" : ""}`;
    byId("player-disc").classList.toggle("is-paused", Boolean(state.paused));
    byId("queue-total-time").textContent = song.isStream ? "Ao vivo" : formatClock(song.duration);
    byId("queueamount").textContent = state.songs.length === 1 ? "Nenhuma na espera" : state.songs.length === 2 ? "1 música" : `${state.songs.length - 1} músicas`;

    progressEl.classList.toggle("is-seekable", canSeek());
    progressEl.classList.toggle("is-locked", !canSeek());
    progressEl.tabIndex = canSeek() ? 0 : -1;
    progressEl.setAttribute("aria-disabled", String(!canSeek()));
    progressEl.setAttribute("aria-valuemax", String(Math.floor(song.duration || 0)));

    const setButton = (action, { enabled = canControl(), label, icon, on } = {}) => {
      const button = document.querySelector(`[data-queue-action="${action}"]`);
      button.disabled = !enabled;
      if (label) { button.title = label; button.setAttribute("aria-label", label); }
      if (icon) button.firstElementChild.className = `fas ${icon}`;
      if (on !== undefined) { button.classList.toggle("player-btn-state-on", on); button.setAttribute("aria-pressed", String(on)); }
    };
    setButton("shuffle");
    setButton("previous");
    setButton("toggle_pause", state.paused ? { label: "Retomar", icon: "fa-play" } : { label: "Pausar", icon: "fa-pause" });
    setButton("skip", { enabled: canSkip() && state.songs.length > 1, label: canControl() ? "Próxima música" : "Votar para pular" });
    setButton("loop_cycle", { label: `Loop: ${LOOP_LABELS[state.repeatMode] || LOOP_LABELS[0]}`, on: state.repeatMode !== 0 });

    volumeEl.disabled = !canControl();
    if (!volumeBusy) {
      volumeEl.value = String(state.volume);
      renderVolume(state.volume);
    }

    renderAccess();
    renderList();
    renderClock();
    loadLyrics(false);
  };

  const applyState = (next) => {
    state = next;
    clock = { positionMs: Number(next.position) || 0, at: performance.now() };
    render();
  };

  document.addEventListener("click", (event) => {
    const tab = event.target.closest("[data-panel-tab]");
    if (tab) return setPanel(tab.dataset.panelTab);

    const actionButton = event.target.closest("[data-queue-action]");
    if (actionButton) {
      if (actionButton.dataset.busy) return undefined;
      // Evita que um clique duplo pule duas músicas.
      actionButton.dataset.busy = "1";
      return runQueueAction(actionButton.dataset.queueAction).finally(() => { delete actionButton.dataset.busy; });
    }

    const jump = event.target.closest("[data-jump]");
    if (!jump) return undefined;
    const index = Number(jump.closest(".queue-track").dataset.index);
    return runQueueAction("play_index", { index, key: state.songs[index]?.key });
  });

  /* ---------- Conexão ao vivo ---------- */

  let source = null;
  let retryTimer = null;
  const setLive = (status) => {
    byId("player-live").dataset.state = status;
    byId("player-live-text").textContent = status === "live" ? "Ao vivo" : "Reconectando";
  };
  const disconnect = () => {
    clearTimeout(retryTimer);
    source?.close();
    source = null;
  };
  const connect = () => {
    disconnect();
    source = new EventSource(`/api/queue/${guildId}/events`);
    source.addEventListener("open", () => setLive("live"));
    source.addEventListener("state", (event) => applyState(JSON.parse(event.data)));
    source.addEventListener("clock", (event) => {
      clock = { positionMs: JSON.parse(event.data).position, at: performance.now() };
    });
    source.addEventListener("error", () => {
      setLive("offline");
      // O navegador só reconecta sozinho em quedas de rede; se o servidor recusar, é preciso tentar de novo.
      if (source?.readyState === EventSource.CLOSED) retryTimer = setTimeout(connect, 5000);
    });
  };

  const tickClock = () => {
    renderClock();
    requestAnimationFrame(tickClock);
  };

  applyState(JSON.parse(byId("player-initial-state").textContent) || { active: false, songs: [] });
  if (!guildId) return;
  connect();
  requestAnimationFrame(tickClock);
  // O navegador permite poucas conexões por site, então abas escondidas liberam a delas.
  document.addEventListener("visibilitychange", () => (document.hidden ? disconnect() : connect()));
})();
