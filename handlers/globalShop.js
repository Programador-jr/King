/** Itens da loja global: valem em todos os servidores e são cadastrados pelo dono do bot. */
const economy = require("../botconfig/economy.json");
const UserCoins = require("../databases/kingcoin");
const { ShopPurchase } = require("../databases/shop");
const { addExtraRounds, getToday } = require("./economyProgress");

/** Ocupa o lugar do ID do servidor nos itens e compras globais. */
const GLOBAL_SHOP = "global";
/** O "slot" é onde o item equipado fica guardado na carteira da pessoa. */
const KINDS = {
  title: { label: "Título", plural: "Títulos", slot: "title" },
  badge: { label: "Emblema", plural: "Emblemas", slot: "badge" },
  banner: { label: "Banner", plural: "Banners", slot: "banner" },
  streakShield: { label: "Proteção de sequência", plural: "Proteções de sequência", maxAmount: 30 },
  casinoRounds: { label: "Rodadas extras no cassino", plural: "Rodadas extras no cassino", maxAmount: economy.casino.maxExtraRoundsPerDay },
};
/** Os emblemas usam emoji no Discord e um ícone do Font Awesome no painel. */
const BADGE_ICONS = {
  crown: "Coroa", gem: "Diamante", "shield-alt": "Escudo", music: "Música", dice: "Dados", star: "Estrela", fire: "Fogo", bolt: "Raio",
  heart: "Coração", dragon: "Dragão", ghost: "Fantasma", trophy: "Troféu", skull: "Caveira", cat: "Gato", leaf: "Folha",
};
/** Uma arte de dashboard/public/banners ou uma imagem externa. */
const BANNER_IMAGE = /^(?:\/banners\/[\w-]{1,60}\.(?:svg|webp)|https:\/\/[^\s"'<>\\]{4,300})$/;
const EMOJI = /^(?:<a?:\w{2,32}:\d{17,20}>|[\p{Extended_Pictographic}\p{Regional_Indicator}](?:\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|\u200d|\ufe0f){0,12})$/u;

/** Valida o que é próprio de cada tipo. Devolve { fields } ou { error }. */
function parseKind(kind, body = {}) {
  if (!Object.hasOwn(KINDS, kind)) return { error: "Escolha o tipo do item." };
  const { maxAmount } = KINDS[kind];
  const icon = kind === "badge" ? String(body.icon || "") : null;
  if (kind === "badge" && !Object.hasOwn(BADGE_ICONS, icon)) return { error: "Escolha o ícone do emblema." };
  const image = kind === "banner" ? String(body.image || "").trim() : null;
  if (kind === "banner" && !BANNER_IMAGE.test(image)) return { error: "Informe a imagem do banner: uma das artes da lista ou um endereço https." };
  const emoji = kind === "badge" ? String(body.emoji || "").trim() : null;
  if (kind === "badge" && !EMOJI.test(emoji)) return { error: "Informe um único emoji para o emblema." };
  const amount = maxAmount ? Number(/^\d{1,4}$/.exec(String(body.amount ?? "").trim())?.[0]) : null;
  if (maxAmount && !(amount >= 1 && amount <= maxAmount)) return { error: `A quantidade precisa ficar entre 1 e ${maxAmount}.` };
  return { fields: { kind, emoji, icon, image, amount } };
}

/** O que a pessoa recebe, para mostrar na loja. */
function describeKind({ kind, emoji, amount }) {
  if (kind === "badge") return `Emblema ${emoji}`;
  if (kind === "banner") return "Banner do seu perfil no painel";
  if (kind === "streakShield") return `Protege a sequência diária por ${amount} ${amount === 1 ? "dia perdido" : "dias perdidos"}`;
  if (kind === "casinoRounds") return `${amount} ${amount === 1 ? "rodada extra" : "rodadas extras"} no cassino, só no dia da compra`;
  return KINDS[kind]?.label || "";
}

/** Motivo pelo qual a pessoa não pode comprar o item, ou null. */
async function findGlobalProblem(userId, item) {
  if (KINDS[item.kind]?.slot) {
    const owned = await ShopPurchase.exists({ guildId: GLOBAL_SHOP, userId, itemNumber: item.number });
    return owned ? "Você já tem este item. Use `/economia equipar` para trocar o que aparece no seu perfil." : null;
  }
  if (item.kind === "casinoRounds") {
    const { maxExtraRoundsPerDay } = economy.casino;
    const extra = (await getToday(userId))?.extraRounds || 0;
    return extra + item.amount > maxExtraRoundsPerDay ? `O limite é de ${maxExtraRoundsPerDay} rodadas extras por dia, e você já tem ${extra}.` : null;
  }
  return null;
}

const wornItem = ({ number, itemNumber, name, emoji, icon, image }) => ({ number: itemNumber ?? number, name, emoji, icon, image });

/** Entrega o item. O que tem slot já sai equipado. */
async function deliverGlobal(userId, item) {
  const slot = KINDS[item.kind]?.slot;
  if (slot) return UserCoins.updateOne({ userId }, { $set: { [slot]: wornItem(item) } });
  if (item.kind === "streakShield") return UserCoins.updateOne({ userId }, { $inc: { streakShields: item.amount } });
  if (item.kind === "casinoRounds") return addExtraRounds(userId, item.amount);
  throw new Error(`Tipo de item desconhecido: ${item.kind}`);
}

/** Equipa um item comprado, ou o tira se já estava equipado. Devolve { item, equipped } ou { error }. */
async function toggleEquipped(userId, number) {
  const item = await ShopPurchase.findOne({ guildId: GLOBAL_SHOP, userId, itemNumber: number }).lean();
  const slot = KINDS[item?.kind]?.slot;
  if (!slot) return { error: "Você não tem um título, emblema ou banner com este código. Veja os seus em `/economia inventario`." };
  const user = await UserCoins.findOne({ userId }).lean();
  const equipped = user?.[slot]?.number !== number;
  await UserCoins.updateOne({ userId }, { $set: { [slot]: equipped ? wornItem(item) : null } });
  return { item, equipped };
}

const listCosmetics = (userId) => ShopPurchase.find({ guildId: GLOBAL_SHOP, userId, kind: { $in: Object.keys(KINDS).filter((kind) => KINDS[kind].slot) } })
  .sort({ createdAt: -1 }).limit(40).lean();

/** Nome com o emblema e o título equipados. */
const decorateName = (user, name) => [user?.badge?.emoji, `**${name}**`, user?.title?.name && `*${user.title.name}*`].filter(Boolean).join(" ");

module.exports = {
  BADGE_ICONS, GLOBAL_SHOP, KINDS, decorateName, deliverGlobal, describeKind, findGlobalProblem, listCosmetics, parseKind, toggleEquipped,
};
