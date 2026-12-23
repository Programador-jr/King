/** Números inteiros como as pessoas escrevem: 5000 ou 5.000. */
const WHOLE = /^(\d+|[1-9]\d{0,2}(?:([.,\s])\d{3})(?:\2\d{3})*)$/;

const formatNumber = (value) => Number(value || 0).toLocaleString("pt-BR");

/** Devolve NaN para o que for ambíguo, como "5,50" ou "1.5", em vez de adivinhar o valor. */
function parseWhole(text) {
  const raw = String(text ?? "").trim();
  if (!WHOLE.test(raw)) return NaN;
  const value = Number(raw.replace(/\D/g, ""));
  return Number.isSafeInteger(value) ? value : NaN;
}

module.exports = { formatNumber, parseWhole };
