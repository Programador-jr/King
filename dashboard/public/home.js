/** Página inicial: troca a moldura e o emblema do cartão de exemplo. */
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
