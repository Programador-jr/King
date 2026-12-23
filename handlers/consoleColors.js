// Substitui o pacote "colors" usando util.styleText, nativo do Node (>= 20.12).
// Mantem a mesma API de getters em String.prototype ("texto".red, "x".bold.grey)
// para nao precisar mexer em todas as chamadas de log do projeto.
const { styleText } = require("node:util");

const STYLE_MAP = {
  // estilos
  bold: "bold",
  dim: "dim",
  italic: "italic",
  underline: "underline",
  inverse: "inverse",
  hidden: "hidden",
  strikethrough: "strikethrough",
  reset: "reset",
  // cores
  black: "black",
  red: "red",
  green: "green",
  yellow: "yellow",
  blue: "blue",
  magenta: "magenta",
  cyan: "cyan",
  white: "white",
  gray: "gray",
  grey: "gray",
  brightRed: "redBright",
  brightGreen: "greenBright",
  brightYellow: "yellowBright",
  brightBlue: "blueBright",
  brightMagenta: "magentaBright",
  brightCyan: "cyanBright",
  brightWhite: "whiteBright",
  // fundos
  bgBlack: "bgBlack",
  bgRed: "bgRed",
  bgGreen: "bgGreen",
  bgYellow: "bgYellow",
  bgBlue: "bgBlue",
  bgMagenta: "bgMagenta",
  bgCyan: "bgCyan",
  bgWhite: "bgWhite",
  bgGray: "bgGray",
  bgGrey: "bgGray",
};

const colorsEnabled = () => {
  if (process.env.NO_COLOR !== undefined && process.env.NO_COLOR !== "") return false;
  if (process.env.FORCE_COLOR !== undefined && process.env.FORCE_COLOR !== "0") return true;
  return Boolean(process.stdout && process.stdout.isTTY);
};

function applyStyle(style, value) {
  const text = String(value);
  if (!colorsEnabled()) return text;
  try {
    return styleText(style, text, { validateStream: false });
  } catch {
    return text;
  }
}

function installConsoleColors() {
  for (const [name, style] of Object.entries(STYLE_MAP)) {
    // Ja instalado? Pula. Metodos HTML legados (ex.: String.prototype.bold()) sao
    // sobrescritos, como o pacote "colors" fazia, para "x".bold.red funcionar.
    const current = Object.getOwnPropertyDescriptor(String.prototype, name);
    if (current && typeof current.get === "function") continue;
    Object.defineProperty(String.prototype, name, {
      configurable: true,
      enumerable: false,
      get() {
        return applyStyle(style, this);
      },
    });
  }
}

installConsoleColors();

module.exports = { installConsoleColors, applyStyle, STYLE_MAP };
