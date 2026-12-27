/** Base de todas as páginas: pop-ups que sobem da base, avisos, menu Explorar e saída da conta. */
(() => {
  const CLOSE_MS = 320;

  // ---------- Pop-ups ----------
  const nativeClose = HTMLDialogElement.prototype.close;
  const nativeShow = HTMLDialogElement.prototype.showModal;
  const closing = new WeakMap();
  let touchedX = null;
  window.addEventListener("pointerdown", (event) => { touchedX = event.clientX; }, { capture: true, passive: true });
  window.addEventListener("keydown", () => { touchedX = null; }, { capture: true, passive: true });
  /** A folha nasce do lado em que a pessoa tocou. Reaberta durante a descida, volta a subir de onde está. */
  HTMLDialogElement.prototype.showModal = function showModal() {
    if (this.classList.contains("k-sheet")) {
      if (this.classList.contains("is-closing")) {
        clearTimeout(closing.get(this));
        this.classList.remove("is-closing");
        return undefined;
      }
      const width = Math.min(this.classList.contains("is-wide") ? 960 : 560, window.innerWidth);
      const x = touchedX === null ? width / 2 : touchedX - (window.innerWidth - width) / 2;
      this.style.setProperty("--k-x", `${Math.min(width, Math.max(0, x))}px`);
    }
    return nativeShow.call(this);
  };
  /** Quem já chama dialog.close() ganha a descida sem mudar nada: a folha só fecha de fato quando ela termina. */
  HTMLDialogElement.prototype.close = function close(value) {
    if (!this.open || !this.classList.contains("k-sheet")) return nativeClose.call(this, value);
    if (this.classList.contains("is-closing")) return undefined;
    this.classList.add("is-closing");
    const instant = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    closing.set(this, setTimeout(() => {
      nativeClose.call(this, value);
      this.classList.remove("is-closing");
    }, instant ? 0 : CLOSE_MS));
    return undefined;
  };
  // cancel não sobe pela página, por isso a captura.
  document.addEventListener("cancel", (event) => {
    if (!event.target.classList?.contains("k-sheet")) return;
    event.preventDefault();
    event.target.close();
  }, true);
  document.addEventListener("click", (event) => {
    const { target } = event;
    const opener = target.closest("[data-sheet]");
    if (opener) document.getElementById(opener.dataset.sheet)?.showModal();
    const closer = target.closest("[data-close-sheet]");
    if (closer) closer.closest("dialog").close();
    // O fundo pertence ao próprio dialog: tocar nele acerta o dialog fora da área visível.
    if (target.matches("dialog.k-sheet")) {
      const { top, left, right } = target.getBoundingClientRect();
      if (event.clientY < top || event.clientX < left || event.clientX > right) target.close();
    }
  });

  // ---------- Avisos ----------
  const ICONS = { success: "fa-check", error: "fa-exclamation-circle", warning: "fa-exclamation-triangle", info: "fa-info" };
  const list = document.createElement("div");
  list.className = "k-toasts";
  list.setAttribute("role", "status");
  list.setAttribute("popover", "manual");
  document.body.append(list);

  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  /** Fechada, a pilha mostra o aviso mais novo e a borda de mais dois. Aberta, mostra todos. */
  const PEEK = 12;
  const GAP = 8;
  const MAX_TOASTS = 6;
  const TOUCH_OPEN_MS = 8000;
  let toasts = [];
  let isOpen = false;
  let touchTimer = null;
  const arrange = () => {
    if (toasts.length < 2) isOpen = false;
    const front = toasts[0]?.height || 0;
    let offset = 0;
    toasts.forEach(({ node, height }, index) => {
      const isBehind = !isOpen && index > 0;
      node.classList.toggle("is-behind", isBehind);
      node.inert = isBehind;
      node.style.zIndex = String(toasts.length - index);
      node.style.height = `${isBehind ? front : height}px`;
      node.style.opacity = isBehind && index > 2 ? "0" : "1";
      node.style.setProperty("--y", `${isOpen ? offset : Math.min(index, 2) * PEEK}px`);
      node.style.setProperty("--s", String(isBehind ? 1 - Math.min(index, 2) * 0.05 : 1));
      offset += height + GAP;
    });
    list.classList.toggle("is-stacked", !isOpen && toasts.length > 1);
    list.style.height = `${isOpen ? offset - GAP : front + Math.min(Math.max(toasts.length - 1, 0), 2) * PEEK}px`;
  };
  const measure = () => {
    for (const item of toasts) { item.node.style.height = "auto"; item.height = item.node.offsetHeight; }
    arrange();
  };
  /** Com a pilha aberta os avisos esperam, para dar tempo de ler todos. */
  const start = (item) => {
    item.startedAt = Date.now();
    item.timer = setTimeout(item.leave, item.left);
  };
  const setOpen = (open) => {
    if (open === isOpen || (open && toasts.length < 2)) return;
    isOpen = open;
    clearTimeout(touchTimer);
    for (const item of toasts) {
      clearTimeout(item.timer);
      if (open) item.left = Math.max(1500, item.left - (Date.now() - item.startedAt));
      else start(item);
    }
    arrange();
  };
  list.addEventListener("pointerenter", (event) => { if (event.pointerType === "mouse") setOpen(true); });
  list.addEventListener("pointerleave", (event) => { if (event.pointerType === "mouse") setOpen(false); });
  list.addEventListener("focusin", (event) => { if (event.target.matches(":focus-visible")) setOpen(true); });
  list.addEventListener("focusout", (event) => { if (!list.contains(event.relatedTarget) && !list.matches(":hover")) setOpen(false); });
  // No toque não há como passar por cima: tocar na pilha abre, e tocar fora fecha.
  list.addEventListener("click", (event) => {
    if (isOpen || event.target.closest("button")) return;
    setOpen(true);
    touchTimer = setTimeout(() => setOpen(false), TOUCH_OPEN_MS);
  });
  document.addEventListener("pointerdown", (event) => { if (!list.contains(event.target)) setOpen(false); });
  window.addEventListener("resize", measure);

  function toast(type, title, message, duration = 5000) {
    const node = element("div", `k-toast is-${type} is-entering`);
    const icon = element("i", `fas ${ICONS[type] || ICONS.info}`);
    icon.setAttribute("aria-hidden", "true");
    const body = element("div");
    if (title) body.append(element("b", "", title));
    if (message) body.append(element("span", "", message));
    const close = element("button");
    close.type = "button";
    close.setAttribute("aria-label", "Fechar aviso");
    close.innerHTML = '<i class="fas fa-times" aria-hidden="true"></i>';
    const item = { node, height: 0, left: duration, startedAt: 0, timer: null };
    item.leave = () => {
      if (!toasts.includes(item)) return;
      clearTimeout(item.timer);
      const wasOpen = isOpen;
      toasts = toasts.filter((other) => other !== item);
      node.classList.add("is-leaving");
      arrange();
      // Sobrou um só: a pilha fechou sozinha e o tempo dele volta a contar.
      if (wasOpen && !isOpen) toasts.forEach(start);
      setTimeout(() => {
        node.remove();
        if (!list.childElementCount) list.hidePopover?.();
      }, CLOSE_MS);
    };
    close.addEventListener("click", item.leave);
    node.append(icon, body, close);
    list.append(node);
    // Reabrir coloca os avisos acima de um pop-up aberto.
    if (list.matches(":popover-open") && document.querySelector("dialog[open]")) list.hidePopover();
    if (!list.matches(":popover-open")) list.showPopover?.();
    item.height = node.offsetHeight;
    toasts.unshift(item);
    while (toasts.length > MAX_TOASTS) toasts.at(-1).leave();
    arrange();
    // A leitura da altura fixa o ponto de partida da entrada.
    void node.offsetHeight;
    node.classList.remove("is-entering");
    if (!isOpen) start(item);
  }

  // ---------- Confirmação ----------
  const confirmation = element("dialog", "k-sheet");
  confirmation.setAttribute("aria-labelledby", "k-confirm-title");
  confirmation.innerHTML = `<div class="k-sheet-body"><div><h2 id="k-confirm-title"></h2><p></p></div>
    <div class="k-sheet-actions"><button type="button" class="k-btn" data-yes>Confirmar</button><button type="button" class="k-btn" data-close-sheet>Cancelar</button></div></div>`;
  document.body.append(confirmation);
  const yes = confirmation.querySelector("[data-yes]");
  let settle = null;
  yes.addEventListener("click", () => { settle?.(true); confirmation.close(); });
  confirmation.addEventListener("close", () => settle?.(false));
  function confirm(title, message, onConfirm, onCancel, type = "warning") {
    settle?.(false);
    return new Promise((resolve) => {
      settle = (accepted) => {
        settle = null;
        (accepted ? onConfirm : onCancel)?.();
        resolve(accepted);
      };
      confirmation.querySelector("h2").textContent = title;
      confirmation.querySelector("p").textContent = message || "";
      yes.className = `k-btn ${type === "danger" ? "is-danger" : "is-main"}`;
      if (!confirmation.open) confirmation.showModal();
    });
  }

  window.showToast = (message, type = "info", duration = 4000) => message && toast(type, "", String(message), duration);
  window.showSuccess = (title, message) => toast("success", title, message);
  window.showError = (title, message) => toast("error", title, message, 8000);
  window.showConfirm = confirm;
  window.openLogoutModal = () => document.getElementById("k-logout")?.showModal();

  const params = new URLSearchParams(window.location.search);
  if (params.get("error")) window.showError("Não deu certo", params.get("error"));
  if (params.get("success")) window.showSuccess("Pronto", params.get("success"));

  // Em uma tela estreita, a aba aberta pode estar fora da parte visível.
  document.addEventListener("DOMContentLoaded", () => {
    for (const current of document.querySelectorAll(":is(.k-tabs, .k-side-links) [aria-current]")) {
      const tabs = current.parentElement;
      tabs.scrollLeft = current.offsetLeft - tabs.offsetLeft - (tabs.clientWidth - current.offsetWidth) / 2;
    }
  });

  // Voltar pelo navegador pode trazer a página congelada com um pop-up aberto.
  window.addEventListener("pageshow", ({ persisted }) => {
    if (persisted) for (const dialog of document.querySelectorAll("dialog.k-sheet[open]")) nativeClose.call(dialog);
  });
})();
