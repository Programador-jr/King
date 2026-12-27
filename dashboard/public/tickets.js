/* Botões que chamam a API de tickets: pedem confirmação, mostram o resultado e recarregam a página. */
document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-ticket-action]");
  if (!button) return;
  const { ticketAction, body = "{}", confirmTitle, confirmText, tone = "info" } = button.dataset;

  const run = async () => {
    button.disabled = true;
    try {
      const response = await fetch(ticketAction, { method: "POST", headers: { "Content-Type": "application/json" }, body, credentials: "same-origin" });
      const data = await response.json();
      if (!data.ok) throw new Error(data.message);
      // O aviso aparece depois da recarga, junto com a lista já atualizada.
      location.assign(`${location.pathname}?success=${encodeURIComponent(data.message || "Pronto.")}`);
    } catch (error) {
      button.disabled = false;
      showError(error.message || "Não foi possível falar com o servidor. Tente de novo.");
    }
  };
  if (confirmTitle) showConfirm(confirmTitle, confirmText, run, null, tone);
  else run();
});
