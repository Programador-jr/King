/** Quiz do site: música do dia, treino e ranking. */
(() => {
  const root = document.getElementById("qz");
  const byId = (id) => document.getElementById(id);
  const { clips: CLIPS, points: POINTS, songs: SONGS } = JSON.parse(byId("qz-data").textContent);
  const LOGGED = Boolean(root.dataset.logged);
  const GUEST_KEY = "king-quiz-visitante";
  const MAX_SUGGESTIONS = 5;
  const TABS = ["daily", "practice", "ranking"];

  /** kind: "daily" ou "practice". Cada aba guarda a própria partida. */
  const games = { daily: null, practice: null };
  let tab = "daily";
  let busy = false;

  const plural = (total, one, many) => `${total.toLocaleString("pt-BR")} ${total === 1 ? one : many}`;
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
  const notify = (message, type = "error") => window.showToast?.(message, type);
  const normalize = (value) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/['’`.]/g, "").replace(/[^\p{L}\p{N}%]+/gu, " ").trim();

  const call = async (path, body) => {
    let response;
    try {
      response = await fetch(path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { headers: { Accept: "application/json" } });
    } catch {
      throw new Error("Sem conexão. Confira a internet e tente de novo.");
    }
    if (response.ok && response.headers.get("content-type")?.startsWith("audio/")) return response.arrayBuffer();
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.ok) throw new Error(response.status === 401 ? "Sua sessão terminou. Entre de novo." : data?.message || "Não consegui concluir agora. Tente de novo.");
    return data;
  };
  /** Um pedido por vez: toque duplo não gasta duas tentativas. */
  const run = async (task) => {
    if (busy) return;
    busy = true;
    root.setAttribute("aria-busy", "true");
    try {
      await task();
    } catch (error) {
      notify(error.message);
    } finally {
      busy = false;
      root.removeAttribute("aria-busy");
    }
  };

  // Som
  let audio = null;
  let playing = null;
  let loadingClip = false;
  const decoded = new Map();
  const isOver = (game) => game.round.status !== "playing";
  const clipIndex = (game) => (isOver(game) ? CLIPS.length - 1 : game.round.tries.length);

  const stop = () => {
    if (!playing) return;
    cancelAnimationFrame(playing.frame);
    playing.source.onended = null;
    playing.source.stop();
    playing = null;
    renderPlay();
    renderRing();
  };
  const getClip = async (game, index) => {
    const key = `${game.kind}:${game.id || game.day}:${game.number}:${index}`;
    if (!decoded.has(key)) {
      const query = new URLSearchParams({ attempt: index, ...(game.kind === "daily" ? { day: game.day } : { id: game.id }) });
      const buffer = await call(`/api/quiz/${game.kind}/clip?${query}`);
      decoded.set(key, await audio.decodeAudioData(buffer));
      if (decoded.size > 12) decoded.delete(decoded.keys().next().value);
    }
    return decoded.get(key);
  };
  const playClip = async () => {
    const game = games[tab];
    if (playing) return stop();
    if (!game || loadingClip) return undefined;
    // O contexto precisa nascer dentro do toque da pessoa, senão o celular o deixa mudo.
    if (!audio) {
      audio = new (window.AudioContext || window.webkitAudioContext)();
      if (navigator.audioSession) navigator.audioSession.type = "playback";
    }
    audio.resume();
    const index = clipIndex(game);
    loadingClip = true;
    renderPlay();
    try {
      const buffer = await getClip(game, index);
      // Trocou de aba ou de música enquanto carregava.
      if (games[tab] !== game || clipIndex(game) !== index) return undefined;
      const source = audio.createBufferSource();
      source.buffer = buffer;
      source.connect(audio.destination);
      playing = { source, index, startedAt: audio.currentTime, seconds: Math.min(CLIPS[index], buffer.duration), frame: 0 };
      source.onended = stop;
      source.start(0, 0, playing.seconds);
      const tick = () => {
        if (!playing) return;
        renderProgress((audio.currentTime - playing.startedAt) / playing.seconds);
        playing.frame = requestAnimationFrame(tick);
      };
      tick();
    } catch (error) {
      notify(error.message || "Não consegui tocar o trecho.");
    } finally {
      loadingClip = false;
      renderPlay();
    }
    return undefined;
  };

  // Anel: um arco por trecho, maior quanto mais longo ele é
  const RADIUS = 90;
  const GAP = 8;
  const weights = CLIPS.map(Math.sqrt);
  const unit = (360 - GAP * CLIPS.length) / weights.reduce((sum, value) => sum + value, 0);
  let angle = GAP / 2;
  const arcs = weights.map((weight) => {
    const arc = { from: angle, to: angle + weight * unit };
    angle = arc.to + GAP;
    return arc;
  });
  const point = (degrees, radius = RADIUS) => {
    const radians = ((degrees - 90) * Math.PI) / 180;
    return [100 + radius * Math.cos(radians), 100 + radius * Math.sin(radians)].map((value) => value.toFixed(2)).join(" ");
  };
  const arcPath = (from, to) => `M ${point(from)} A ${RADIUS} ${RADIUS} 0 ${to - from > 180 ? 1 : 0} 1 ${point(to)}`;
  const svg = (tag, attributes) => {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    return node;
  };
  const ring = byId("qz-ring");
  const segments = arcs.map(({ from, to }, index) => {
    const path = svg("path", { d: arcPath(from, to) });
    const [x, y] = point((from + to) / 2, 76).split(" ");
    const label = svg("text", { x, y });
    label.textContent = `${CLIPS[index]}s`;
    ring.append(path, label);
    return { path, label };
  });
  const progress = svg("path", { class: "qz-progress", visibility: "hidden" });
  ring.append(progress);
  const renderProgress = (ratio) => {
    if (!playing) return progress.setAttribute("visibility", "hidden");
    const { from, to } = arcs[playing.index];
    progress.setAttribute("d", arcPath(from, from + (to - from) * Math.min(1, Math.max(0.01, ratio))));
    return progress.setAttribute("visibility", "visible");
  };
  const renderRing = () => {
    const { round } = games[tab] || { round: { status: "playing", tries: [] } };
    segments.forEach(({ path, label }, index) => {
      const tried = round.tries[index];
      let state = "";
      if (tried !== undefined) state = tried ? "is-missed" : "is-skipped";
      else if (index === round.tries.length) state = round.status === "won" ? "is-won" : "is-current";
      path.setAttribute("class", state);
      label.setAttribute("class", state);
    });
    renderProgress(0);
  };
  const renderPlay = () => {
    const button = byId("qz-play");
    const [name, label] = loadingClip ? ["fa-circle-notch fa-spin", "Carregando o trecho"] : playing ? ["fa-stop", "Parar"] : ["fa-play", "Tocar o trecho"];
    button.replaceChildren(icon(name));
    button.setAttribute("aria-label", label);
    button.disabled = loadingClip;
    byId("qz-dial").classList.toggle("is-playing", Boolean(playing));
  };

  // Partida
  const button = (className, name, label, onClick) => {
    const node = element("button", className);
    node.type = "button";
    node.append(icon(name), label);
    node.addEventListener("click", onClick);
    return node;
  };
  const link = (name, label, href, external) => {
    const node = element("a", "qz-quiet");
    node.href = href;
    if (external) Object.assign(node, { target: "_blank", rel: "noopener noreferrer" });
    node.append(icon(name), label);
    return node;
  };
  const share = async (game) => {
    const { status, tries, points } = game.round;
    const result = status === "won" ? `acertei ouvindo ${CLIPS[tries.length]} s e fiz ${plural(points, "ponto", "pontos")}` : "não acertei desta vez";
    const text = `Quiz do King, música do dia ${game.number}: ${result}. Que música é essa?`;
    const url = `${window.location.origin}/quiz`;
    if (navigator.share) {
      try { await navigator.share({ text, url }); } catch { /* A pessoa fechou a janela de compartilhar. */ }
      return;
    }
    try {
      await navigator.clipboard.writeText(`${text} ${url}`);
      notify("Resultado copiado.", "success");
    } catch {
      notify("Não consegui copiar o resultado.");
    }
  };

  const renderTries = ({ kind, round }) => {
    const rows = round.tries.map((text) => ({ name: text ? "fa-times" : "fa-forward", text: text || "Pulou" }));
    if (round.status === "won") rows.push({ name: "fa-check", text: round.answer.title });
    byId("qz-tries").replaceChildren(...(kind === "practice" && games.practice.options ? [] : rows).map(({ name, text }) => {
      const row = element("li");
      row.append(icon(name), element("span", "", text));
      return row;
    }));
  };
  const renderOptions = (game) => {
    byId("qz-options").replaceChildren(...(game.options || []).map(({ title, artist }) => {
      const node = element("button");
      node.type = "button";
      node.append(element("span", "", title), element("small", "", artist));
      const wrong = game.round.tries.includes(title);
      node.disabled = wrong;
      node.classList.toggle("is-wrong", wrong);
      node.addEventListener("click", () => answer(title));
      return node;
    }));
  };
  const renderResult = (game) => {
    const { round } = game;
    const won = round.status === "won";
    const { title, artist, cover, link: page } = round.answer;
    byId("qz-result").classList.toggle("is-won", won);
    byId("qz-verdict").textContent = won ? `Acertou em ${CLIPS[round.tries.length]} s` : "Não foi desta vez";
    byId("qz-answer").textContent = `${title}, de ${artist}`;
    const earned = [won && plural(round.points, "ponto", "pontos"), game.earned && plural(game.earned, "King Coin", "King Coins")].filter(Boolean);
    byId("qz-earned").textContent = earned.length ? `Você ganhou ${earned.join(" e ")}.` : "";

    const actions = [];
    if (game.kind === "practice") {
      if (game.finished) {
        byId("qz-earned").textContent = `Fim do treino: ${game.hits} de ${game.total} acertos, ${plural(game.score, "ponto", "pontos")} e ${plural(game.coins, "King Coin", "King Coins")}.`;
        actions.push(button("qz-primary", "fa-redo", "Treinar de novo", () => { games.practice = null; render(); }));
      } else actions.push(button("qz-primary", "fa-forward", "Próxima música", nextSong));
    } else actions.push(button("qz-primary", "fa-share-alt", "Compartilhar", () => share(game)));
    actions.push(link("fa-headphones", "Tocar no King", `/player?${new URLSearchParams({ q: `${title} ${artist}` })}`));
    if (page) actions.push(link("fa-external-link-alt", "Ver no Deezer", page, true));
    byId("qz-actions").replaceChildren(...actions);

    const image = byId("qz-cover");
    const fallback = root.dataset.fallbackCover;
    image.onerror = () => { image.onerror = null; image.src = fallback; };
    image.src = cover || fallback;
  };
  const renderCountdown = () => {
    const game = games.daily;
    const visible = tab === "daily" && game && isOver(game);
    byId("qz-next").hidden = !visible;
    if (!visible) return;
    const left = Math.max(0, Math.round((game.endsAt - Date.now()) / 1000));
    const parts = [Math.floor(left / 3600), Math.floor((left % 3600) / 60), left % 60].map((value) => String(value).padStart(2, "0"));
    byId("qz-next").textContent = left ? `Próxima música em ${parts.join(":")}` : "A música nova já saiu. Atualize a página.";
  };

  const render = () => {
    const game = games[tab];
    for (const name of TABS) {
      const selected = name === tab;
      byId(`qz-tab-${name}`).setAttribute("aria-selected", String(selected));
      byId(`qz-tab-${name}`).tabIndex = selected ? 0 : -1;
    }
    byId("qz-ranking").hidden = tab !== "ranking";
    byId("qz-setup").hidden = tab !== "practice" || Boolean(game);
    byId("qz-game").hidden = !game;
    byId("qz-tab-practice").setAttribute("aria-controls", games.practice ? "qz-game" : "qz-setup");
    if (!game) return;

    const over = isOver(game);
    const index = clipIndex(game);
    byId("qz-game").setAttribute("aria-labelledby", `qz-tab-${tab}`);
    byId("qz-title").textContent = tab === "daily" ? `Música do dia ${game.number}` : `Música ${game.number} de ${game.total}`;
    byId("qz-score").textContent = tab === "practice" ? plural(game.score, "ponto", "pontos") : "";
    byId("qz-dial").classList.toggle("is-over", over);
    byId("qz-cover").hidden = !over;
    byId("qz-worth").textContent = over ? "" : `${CLIPS[index]} s de música. Vale ${POINTS[index]} pontos.`;
    byId("qz-worth").hidden = over;
    byId("qz-answering").hidden = over;
    byId("qz-result").hidden = !over;
    byId("qz-form").hidden = Boolean(game.options);
    byId("qz-options").hidden = !game.options;
    const next = CLIPS[index + 1];
    byId("qz-skip").textContent = next ? `Pular e ouvir ${next} s` : "Desistir e ver a resposta";
    renderOptions(game);
    renderTries(game);
    renderRing();
    renderPlay();
    if (over) renderResult(game);
    renderCountdown();
  };
  const renderStats = (stats) => {
    if (!stats) return;
    byId("qz-streak").textContent = stats.streak;
    byId("qz-streak-label").textContent = stats.streak === 1 ? "dia seguido" : "dias seguidos";
    byId("qz-stat-points").textContent = stats.points.toLocaleString("pt-BR");
    byId("qz-stat-wins").textContent = `${stats.wins} de ${stats.games}`;
    byId("qz-stat-best").textContent = plural(stats.bestStreak, "dia", "dias");
  };

  const setDaily = (data, earned) => {
    games.daily = { kind: "daily", ...data, earned, endsAt: Date.now() + data.nextIn * 1000 };
    renderStats(data.stats);
  };
  const setPractice = (data) => { games.practice = { kind: "practice", ...data }; };
  const readGuest = (day) => {
    try {
      const saved = JSON.parse(localStorage.getItem(GUEST_KEY));
      return saved?.day === day && Array.isArray(saved.round?.tries) ? saved.round : null;
    } catch {
      return null;
    }
  };
  const loadDaily = async () => {
    const data = await call("/api/quiz/daily");
    if (!LOGGED) data.round = readGuest(data.day) || data.round;
    setDaily(data);
    render();
  };

  const sendGuess = async (game, guess) => {
    const attempt = game.round.tries.length;
    if (game.kind === "practice") return setPractice(await call("/api/quiz/practice/guess", { id: game.id, number: game.number, attempt, guess }));
    if (LOGGED) {
      const data = await call("/api/quiz/daily", { day: game.day, attempt, guess });
      return setDaily(data, data.coins);
    }
    const { correct, round } = await call(`/api/quiz/daily/check?${new URLSearchParams({ day: game.day, attempt, guess })}`);
    const updated = { ...round, tries: correct ? game.round.tries : [...game.round.tries, guess] };
    try { localStorage.setItem(GUEST_KEY, JSON.stringify({ day: game.day, round: updated })); } catch { /* Sem armazenamento, a partida vale só nesta visita. */ }
    games.daily = { ...game, round: updated };
    return undefined;
  };
  const answer = (guess) => run(async () => {
    const game = games[tab];
    if (!game || isOver(game)) return;
    stop();
    await sendGuess(game, guess);
    byId("qz-guess").value = "";
    showSuggestions([]);
    render();
    const current = games[tab];
    if (!current) return;
    // Errou ou pulou: o trecho maior já começa. No fim, a música toca com a resposta.
    if (isOver(current)) byId("qz-actions").firstElementChild.focus({ preventScroll: true });
    if (audio) playClip();
  });
  /** No celular a pessoa estava lá embaixo, no botão: a música nova volta para o alto da tela. */
  const showStage = () => { if (byId("qz-game").getBoundingClientRect().top < 60) byId("qz-game").scrollIntoView({ block: "start" }); };
  const nextSong = () => run(async () => {
    stop();
    const { id, number } = games.practice;
    setPractice(await call("/api/quiz/practice/next", { id, number }));
    render();
    showStage();
    playClip();
  });

  // Sugestões
  const input = byId("qz-guess");
  const list = byId("qz-suggestions");
  const names = SONGS.map((entry) => {
    const [title, artist] = entry.split(" | ");
    return { title, artist, search: ` ${normalize(title)} ${normalize(artist)}` };
  });
  let shown = [];
  let selected = -1;
  const showSuggestions = (items) => {
    shown = items;
    selected = -1;
    list.replaceChildren(...items.map(({ title, artist }, index) => {
      const row = element("li");
      row.id = `qz-suggestion-${index}`;
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", "false");
      row.append(element("span", "", title), element("small", "", artist));
      // mousedown vem antes do campo perder o foco e fechar a lista.
      row.addEventListener("mousedown", (event) => { event.preventDefault(); choose(index); });
      return row;
    }));
    list.hidden = !items.length;
    input.setAttribute("aria-expanded", String(Boolean(items.length)));
    input.removeAttribute("aria-activedescendant");
  };
  const choose = (index) => {
    input.value = shown[index].title;
    showSuggestions([]);
  };
  const highlight = (index) => {
    selected = (index + shown.length) % shown.length;
    [...list.children].forEach((row, position) => row.setAttribute("aria-selected", String(position === selected)));
    input.setAttribute("aria-activedescendant", `qz-suggestion-${selected}`);
  };
  input.addEventListener("input", () => {
    const query = normalize(input.value);
    showSuggestions(query.length < 2 ? [] : names.filter(({ search }) => search.includes(` ${query}`)).slice(0, MAX_SUGGESTIONS));
  });
  input.addEventListener("keydown", (event) => {
    if (!shown.length) return;
    if (event.key === "ArrowDown") { event.preventDefault(); highlight(selected + 1); }
    if (event.key === "ArrowUp") { event.preventDefault(); highlight(selected < 0 ? shown.length - 1 : selected - 1); }
    if (event.key === "Escape") showSuggestions([]);
    if (event.key === "Enter" && selected >= 0) { event.preventDefault(); choose(selected); }
  });
  input.addEventListener("blur", () => showSuggestions([]));

  byId("qz-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const guess = input.value.trim();
    if (guess) answer(guess);
    else input.focus();
  });
  byId("qz-skip").addEventListener("click", () => answer(""));
  byId("qz-play").addEventListener("click", playClip);
  byId("qz-setup-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    const form = new FormData(event.target);
    run(async () => {
      setPractice(await call("/api/quiz/practice", { theme: form.get("theme"), mode: form.get("mode"), total: Number(form.get("total")) }));
      render();
      showStage();
    });
  });

  // Ranking
  const loadRanking = async () => {
    const { rows, me } = await call("/api/quiz/ranking");
    byId("qz-position").textContent = me ? `Você está em ${me.position}º lugar, com ${plural(me.points, "ponto", "pontos")}.` : "Acerte uma música do dia para entrar no ranking.";
    byId("qz-rows").replaceChildren(...rows.map(({ id, name, avatar, points, games: played, wins }, index) => {
      const row = element("li");
      const person = element("a", me?.id === id ? "is-me" : "");
      person.href = me?.id === id ? "/perfil" : `/perfil/u/${id}`;
      const image = element("img");
      Object.assign(image, { src: avatar, alt: "", loading: "lazy" });
      const text = element("span");
      text.append(element("b", "", name), element("small", "", `${wins} de ${plural(played, "música", "músicas")}`));
      person.append(element("em", "", index + 1), image, text, element("strong", "", points.toLocaleString("pt-BR")));
      row.append(person);
      return row;
    }));
  };

  const openTab = (name, focus) => {
    if (name === tab) return;
    stop();
    tab = name;
    render();
    if (focus) byId(`qz-tab-${name}`).focus();
    if (name === "ranking" && LOGGED) loadRanking().catch((error) => notify(error.message));
  };
  for (const name of TABS) {
    const node = byId(`qz-tab-${name}`);
    node.addEventListener("click", () => openTab(name));
    node.addEventListener("keydown", (event) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (step) openTab(TABS[(TABS.indexOf(name) + step + TABS.length) % TABS.length], true);
    });
  }
  document.addEventListener("visibilitychange", () => { if (document.hidden) stop(); });
  setInterval(renderCountdown, 1000);
  loadDaily().catch((error) => notify(error.message));
})();
