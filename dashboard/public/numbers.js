/** Separa os milhares enquanto a pessoa digita: 5000 vira 5.000. O servidor aceita os dois formatos. */
(() => {
  const format = (digits) => digits.replace(/^0+(?=\d)/, "").replace(/\B(?=(\d{3})+$)/g, ".");

  function check(input) {
    const value = Number(input.value.replace(/\D/g, ""));
    const { min, max } = input.dataset;
    let problem = "";
    if (input.value && min && value < Number(min)) problem = `O valor mínimo é ${format(min)}.`;
    if (input.value && max && value > Number(max)) problem = `O valor máximo é ${format(max)}.`;
    input.setCustomValidity(problem);
  }

  document.addEventListener("input", ({ target }) => {
    if (!target.matches?.("input[data-number]")) return;
    // O cursor fica depois dos mesmos dígitos, mesmo quando um ponto entra ou sai.
    const digitsAfter = target.value.slice(target.selectionEnd).replace(/\D/g, "").length;
    target.value = format(target.value.replace(/\D/g, ""));
    let position = target.value.length;
    for (let left = digitsAfter; left > 0 && position > 0; position -= 1) if (target.value[position - 1] !== ".") left -= 1;
    target.setSelectionRange(position, position);
    check(target);
  });
})();
