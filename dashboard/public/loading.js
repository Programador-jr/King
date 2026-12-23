/** Carregamento entre páginas: skeleton no formato do destino, ou tela de espera quando há uma ação em andamento. */
(() => {
  const NAVIGATION_DELAY_MS = 200;
  const ACTION_DELAY_MS = 500;
  /** Se a página não mudar (download, conexão interrompida), a tela volta a ficar livre. */
  const GIVE_UP_MS = 20_000;
  const logo = document.currentScript?.dataset.logo;

  const block = (name, count = 1) => `<div class="skeleton sk-${name}"></div>`.repeat(count);
  const group = (name, content) => `<div class="sk-${name}">${content}</div>`;
  const profileTop = block("banner") + group("chips", block("chip", 3));
  const card = group("card", block("thumb") + block("line", 2) + block("button"));
  const LAYOUTS = [
    [/^\/perfil\/ranking/, () => profileTop + group("podium", block("podium-card", 3)) + block("row", 5)],
    [/^\/perfil\/loja/, () => profileTop + block("title") + group("grid", card.repeat(8))],
    [/^\/perfil/, () => profileTop + group("columns", block("panel", 4))],
    [/^\/(dashboard|queuedashboard)\/?$/, () => block("title") + block("line") + group("grid", card.repeat(8))],
    [/^\/(dashboard|dev|queue|tickets)\//, () => block("title") + block("line") + block("panel", 3)],
    [/^\/dev/, () => block("title") + block("line") + block("panel", 3)],
    [/^/, () => block("title") + block("line", 3) + group("columns", block("panel", 4))],
  ];
  /** Entrar e sair passam pelo Discord, então não há formato de página para antecipar. */
  const WAIT_PATHS = /^\/(login|logout|callback)/;

  let timer;
  let giveUpTimer;
  let screen;
  let busyButton;

  function hide() {
    clearTimeout(timer);
    clearTimeout(giveUpTimer);
    screen?.remove();
    screen = null;
    if (busyButton) {
      busyButton.classList.remove("btn-loading");
      busyButton.disabled = false;
      busyButton = null;
    }
  }

  function show(content, label, isWait) {
    screen?.remove();
    screen = document.createElement("div");
    screen.className = `page-loading${isWait ? " is-wait" : ""}`;
    screen.setAttribute("role", "status");
    screen.innerHTML = `<div class="page-loading-body" aria-hidden="true">${content}</div><p></p>`;
    screen.querySelector("p").textContent = label;
    if (isWait && logo) {
      const image = new Image();
      image.src = logo;
      image.alt = "";
      screen.querySelector(".page-loading-ring").append(image);
    }
    // O menu continua visível e clicável acima do skeleton.
    const nav = document.querySelector(".wrapper nav");
    screen.style.top = isWait ? "0" : `${Math.max(0, nav?.getBoundingClientRect().bottom || 0)}px`;
    document.body.append(screen);
  }

  function schedule(delay, render) {
    clearTimeout(timer);
    clearTimeout(giveUpTimer);
    timer = setTimeout(render, delay);
    giveUpTimer = setTimeout(hide, GIVE_UP_MS);
  }

  const showWait = (label) => show('<div class="page-loading-ring"></div>', label, true);
  function goTo(url) {
    if (WAIT_PATHS.test(url.pathname)) return schedule(NAVIGATION_DELAY_MS, () => showWait("Conectando ao Discord"));
    const [, layout] = LAYOUTS.find(([path]) => path.test(url.pathname));
    return schedule(NAVIGATION_DELAY_MS, () => show(layout(), "Carregando a página", false));
  }

  // Na janela, para rodar depois dos scripts da página, que podem cancelar o clique ou o envio.
  window.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest?.("a[href]");
    if (!link || link.hasAttribute("download") || (link.target && link.target !== "_self")) return;
    const url = new URL(link.href, location.href);
    if (url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
    const isSamePage = url.pathname === location.pathname && url.search === location.search;
    if (isSamePage && url.href.includes("#")) return;
    goTo(url);
  });

  window.addEventListener("submit", (event) => {
    const form = event.target;
    if (event.defaultPrevented || (form.target && form.target !== "_self")) return;
    const button = event.submitter || form.querySelector('button[type="submit"], input[type="submit"]');
    if (button) {
      busyButton = button;
      button.classList.add("btn-loading");
      // Só depois do envio: um botão desligado não manda o próprio valor.
      setTimeout(() => { if (busyButton === button) button.disabled = true; });
    }
    const url = new URL(form.action, location.href);
    if (form.method === "get") return goTo(url);
    return schedule(ACTION_DELAY_MS, () => showWait(WAIT_PATHS.test(url.pathname) ? "Saindo" : "Concluindo"));
  });

  // Voltar pelo navegador pode trazer a página congelada com o carregamento aberto.
  window.addEventListener("pageshow", (event) => { if (event.persisted) hide(); });
  document.addEventListener("keydown", (event) => { if (event.key === "Escape" && screen) hide(); });

  for (const image of document.querySelectorAll("main img, .server-avatar")) {
    if (image.complete) continue;
    image.classList.add("image-loading");
    for (const type of ["load", "error"]) image.addEventListener(type, () => image.classList.remove("image-loading"), { once: true });
  }
})();
