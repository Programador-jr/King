/** Página inicial: conversas da abertura e cartão de exemplo. */
(() => {
  const tabs = [...document.querySelectorAll(".hm-tabs [role=tab]")];
  const openTab = (index, focus) => {
    const next = (index + tabs.length) % tabs.length;
    tabs.forEach((tab, position) => {
      const selected = position === next;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
      document.getElementById(tab.getAttribute("aria-controls")).hidden = !selected;
    });
    const list = tabs[next].parentElement;
    list.scrollTo({ left: tabs[next].offsetLeft - list.offsetLeft - 16, behavior: "smooth" });
    if (focus) tabs[next].focus({ preventScroll: true });
  };
  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => openTab(index));
    tab.addEventListener("keydown", (event) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (step) openTab(index + step, true);
    });
  });

  document.querySelector(".home-try")?.addEventListener("click", ({ target, currentTarget }) => {
    const button = target.closest("button");
    if (!button) return;
    for (const other of button.parentElement.children) other.setAttribute("aria-pressed", String(other === button));
    const card = currentTarget.querySelector(".profile-head");
    const { frame, spot, badge } = button.dataset;
    if (badge) {
      card.querySelector(".profile-badge").src = badge;
      return;
    }
    card.querySelector(".profile-banner").src = frame;
    const [x, y, size] = spot.split(",");
    for (const [name, value] of Object.entries({ x, y, size })) card.style.setProperty(`--avatar-${name}`, value);
  });
})();
