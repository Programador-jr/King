/** Emblemas do perfil. A mesma arte de dashboard/public/badges aparece no painel e vira emoji do bot no Discord. */
const path = require("node:path");

const ART_DIR = path.join(__dirname, "../dashboard/public/badges");
/** O emoji comum só aparece enquanto a arte ainda não foi enviada ao Discord. */
const BADGES = {
  crown: ["Coroa", "👑"], gem: ["Diamante", "💎"], "shield-alt": ["Escudo", "🛡️"], music: ["Música", "🎵"], dice: ["Dados", "🎲"],
  star: ["Estrela", "⭐"], fire: ["Fogo", "🔥"], bolt: ["Raio", "⚡"], heart: ["Coração", "❤️"], dragon: ["Dragão", "🐉"],
  ghost: ["Fantasma", "👻"], trophy: ["Troféu", "🏆"], skull: ["Caveira", "💀"], cat: ["Gato", "🐈"], leaf: ["Folha", "🍃"],
  sword: ["Espada", "🗡️"], gauntlet: ["Manopla", "🧤"], mace: ["Maça", "🔨"], axe: ["Machado", "🪓"], banner: ["Estandarte", "🚩"],
  swords: ["Espadas cruzadas", "⚔️"], wolf: ["Lobo", "🐺"], breastplate: ["Couraça", "🦺"], horse: ["Cavaleiro", "🏇"],
  griffin: ["Grifo", "🦅"], lion: ["Leão", "🦁"], castle: ["Castelo", "🏰"], helm: ["Elmo", "🪖"], wyvern: ["Wyvern", "🐲"],
  reaper: ["Rei caído", "☠️"], king: ["Rei no trono", "🤴"],
};
const BADGE_ICONS = Object.fromEntries(Object.entries(BADGES).map(([icon, [label]]) => [icon, label]));
const DISCORD_EMOJI = /^<a?:\w{2,32}:(\d{17,20})>$/;

const uploaded = new Map();
const emojiName = (icon) => `king_${icon.replace(/\W/g, "_")}`;
const isDiscordEmoji = (text) => DISCORD_EMOJI.test(text || "");

/** Texto que mostra o emblema em uma mensagem. O emoji escolhido no cadastro vem antes da arte. */
function badgeEmoji(badge) {
  if (!badge) return "";
  if (isDiscordEmoji(badge.emoji)) return badge.emoji;
  return uploaded.get(badge.icon) || BADGES[badge.icon]?.[1] || badge.emoji || "";
}

/** Endereço da imagem do emblema no painel. */
function badgeImage(badge) {
  const id = DISCORD_EMOJI.exec(badge?.emoji || "")?.[1];
  if (id) return `https://cdn.discordapp.com/emojis/${id}.webp?size=128`;
  return `/badges/${Object.hasOwn(BADGES, badge?.icon || "") ? badge.icon : "star"}.png`;
}

/** Envia ao Discord as artes que ainda não são emojis do bot. Eles funcionam em qualquer servidor. */
async function syncBadgeEmojis(client) {
  try {
    const manager = client.application.emojis;
    const existing = new Map([...(await manager.fetch()).values()].map((emoji) => [emoji.name, emoji]));
    for (const icon of Object.keys(BADGES)) {
      const name = emojiName(icon);
      const emoji = existing.get(name) || await manager.create({ name, attachment: path.join(ART_DIR, `${icon}.png`) });
      uploaded.set(icon, `<:${name}:${emoji.id}>`);
    }
  } catch (error) {
    console.error("[Emblemas] Falha ao enviar os emojis:", error?.message || error);
  }
  return uploaded.size;
}

module.exports = { BADGE_ICONS, badgeEmoji, badgeImage, isDiscordEmoji, syncBadgeEmojis };
