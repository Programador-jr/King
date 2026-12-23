/** Pede confirmação antes de enviar o formulário de um botão com data-confirm. "{valor}" vira o número digitado. */
document.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-confirm]");
  if (!button || button.dataset.confirmed) return;
  event.preventDefault();
  if (!button.form.reportValidity()) return;
  const value = button.form.querySelector("[data-number]")?.value || "";
  const alerts = window.alertSystem || new AlertSystem();
  if (!await alerts.confirm(button.dataset.confirm.replace("{valor}", value), button.dataset.confirmText, null, null, "info")) return;
  button.dataset.confirmed = "1";
  button.form.requestSubmit(button);
  delete button.dataset.confirmed;
});
