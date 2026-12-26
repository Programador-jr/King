/**
 * Ícones do player no Discord, no mesmo desenho dos botões do site (Font Awesome Free, CC BY 4.0).
 * Ficam cadastrados como emojis do próprio bot, então funcionam em qualquer servidor.
 */
const path = require("node:path");
const { syncBotEmojis } = require("./botEmojis");

const EMOJI_DIR = path.join(__dirname, "../assets/emojis");

/** Os antigos valem até o cadastro terminar, ou se ele falhar. */
const ICONS = {
  shuffle: "<:shuffle:893942706269749278>",
  previous: "<:voltar:893930880307961886>",
  pause: "<:pause:893930949149097985>",
  play: "<:play:893931043571249174>",
  skip: "<:avancar:893930980312760390>",
  loop: "<:autoplay1:893938933891756073>",
  autoplay: "<:autoplay:893912311729897544>",
  lyrics: "<:lirycs:893930920212586537>",
  queue: "<:queue:893912259535966238>",
  stop: "<:stop:893931070410604594>",
  volume: "<:volume:893912366905954365>",
  filter: "<:filter:893938850311835658>",
  replay: "<:music:1562592330651934740>",
};

async function syncPlayerIcons(client) {
  try {
    const emojis = Object.keys(ICONS).map((key) => ({ key, name: `player_${key}`, file: path.join(EMOJI_DIR, `player_${key}.png`) }));
    await syncBotEmojis(client, emojis, (key, emoji) => { ICONS[key] = emoji; });
    console.log("[Player] Ícones prontos.");
  } catch (error) {
    console.error("[Player] Falha ao enviar os ícones, os antigos continuam:", error?.message || error);
  }
}

module.exports = { ICONS, syncPlayerIcons };
