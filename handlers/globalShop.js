/** Itens da loja global: valem em todos os servidores e são cadastrados pelo dono do bot. */
const economy = require("../botconfig/economy.json");
const UserCoins = require("../databases/kingcoin");
const { ShopPurchase } = require("../databases/shop");
const { BADGE_ICONS, badgeEmoji, isDiscordEmoji } = require("./badges");
const { isEpicBanner } = require("./banners");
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
/** Uma arte de dashboard/public/banners ou uma imagem externa. */
const BANNER_IMAGE = /^(?:\/banners\/[\w-]{1,60}\.(?:svg|webp)|https:\/\/[^\s"'<>\\]{4,300})$/;
/** Do mais raro ao mais comum. Sem raridade escolhida, vale a faixa de preço. */
const RARITIES = {
  mythic: { label: "Mítico", from: 35000 },
  legendary: { label: "Lendário", from: 16000 },
  epic: { label: "Épico", from: 6000 },
  rare: { label: "Raro", from: 2000 },
  common: { label: "Comum", from: 0 },
};
/** Seções das lojas do painel e do Discord. */
const SECTIONS = [
  { id: "molduras", label: "Molduras", hint: "Banners que emolduram a sua foto, o seu nome, o saldo e a posição", icon: "crown", has: ({ kind, image }) => kind === "banner" && isEpicBanner(image) },
  { id: "banners", label: "Banners", hint: "Ficam no topo do seu perfil e na sua linha do ranking", icon: "image", has: ({ kind, image }) => kind === "banner" && !isEpicBanner(image) },
  { id: "emblemas", label: "Emblemas", hint: "Ficam ao lado do seu nome, aqui e no Discord", icon: "shield-alt", has: ({ kind }) => kind === "badge" },
  { id: "titulos", label: "Títulos", hint: "Aparecem com o seu nome no perfil e no ranking", icon: "font", has: ({ kind }) => kind === "title" },
  { id: "vantagens", label: "Vantagens", hint: "Valem para a recompensa diária e para o cassino", icon: "bolt", has: ({ kind }) => Boolean(kind) && !KINDS[kind]?.slot },
];

const rarityOf = ({ rarity, price }) => (Object.hasOwn(RARITIES, rarity || "") ? rarity : Object.keys(RARITIES).find((id) => price >= RARITIES[id].from) || "common");

/** Agrupa por raridade, da maior para a menor, com os mais caros primeiro. */
const groupByRarity = (items) => Object.entries(RARITIES).map(([id, { label }]) => ({
  id, label, items: items.filter((item) => rarityOf(item) === id).sort((a, b) => b.price - a.price),
})).filter((group) => group.items.length);

/** Valida o que é próprio de cada tipo. Devolve { fields } ou { error }. */
function parseKind(kind, body = {}) {
  if (!Object.hasOwn(KINDS, kind)) return { error: "Escolha o tipo do item." };
  const { maxAmount } = KINDS[kind];
  const icon = kind === "badge" ? String(body.icon || "") : null;
  if (kind === "badge" && !Object.hasOwn(BADGE_ICONS, icon)) return { error: "Escolha o ícone do emblema." };
  const image = kind === "banner" ? String(body.image || "").trim() : null;
  if (kind === "banner" && !BANNER_IMAGE.test(image)) return { error: "Informe a imagem do banner: uma das artes da lista ou um endereço https." };
  const emoji = (kind === "badge" && String(body.emoji || "").trim()) || null;
  if (emoji && !isDiscordEmoji(emoji)) return { error: "O emoji precisa ser do Discord, no formato <:nome:id>. Deixe vazio para usar a arte do emblema." };
  const rarity = String(body.rarity || "") || null;
  if (rarity && !Object.hasOwn(RARITIES, rarity)) return { error: "Escolha a raridade do item." };
  const amount = maxAmount ? Number(/^\d{1,4}$/.exec(String(body.amount ?? "").trim())?.[0]) : null;
  if (maxAmount && !(amount >= 1 && amount <= maxAmount)) return { error: `A quantidade precisa ficar entre 1 e ${maxAmount}.` };
  return { fields: { kind, emoji, icon, image, amount, rarity } };
}

/** O que a pessoa recebe, para mostrar na loja. */
function describeKind({ kind, emoji, icon, amount }) {
  if (kind === "badge") return `Emblema ${badgeEmoji({ emoji, icon })}`;
  if (kind === "banner") return "Banner do seu perfil e do ranking";
  if (kind === "streakShield") return `Protege a sequência diária por ${amount} ${amount === 1 ? "dia perdido" : "dias perdidos"}`;
  if (kind === "casinoRounds") return `${amount} ${amount === 1 ? "rodada extra" : "rodadas extras"} no cassino, só no dia da compra`;
  return KINDS[kind]?.label || "";
}

/** Motivo pelo qual a pessoa não pode receber o item, ou null. Com isGift, a resposta é para quem presenteia. */
async function findGlobalProblem(userId, item, isGift = false) {
  if (KINDS[item.kind]?.slot) {
    const owned = await ShopPurchase.exists({ guildId: GLOBAL_SHOP, userId, itemNumber: item.number });
    if (owned && isGift) return "Esta pessoa já tem este item.";
    return owned ? "Você já tem este item. Use `/economia equipar` para trocar o que aparece no seu perfil." : null;
  }
  if (item.kind === "casinoRounds") {
    const { maxExtraRoundsPerDay } = economy.casino;
    const extra = (await getToday(userId))?.extraRounds || 0;
    if (extra + item.amount <= maxExtraRoundsPerDay) return null;
    return isGift ? "Esta pessoa já está no limite de rodadas extras de hoje." : `O limite é de ${maxExtraRoundsPerDay} rodadas extras por dia, e você já tem ${extra}.`;
  }
  return null;
}

const wornItem = ({ number, itemNumber, name, emoji, icon, image }) => ({ number: itemNumber ?? number, name, emoji, icon, image });

/** Entrega o item. O que tem slot já sai equipado, menos nos presentes: quem recebe escolhe o que usar. */
async function deliverGlobal(userId, item, isGift = false) {
  const slot = KINDS[item.kind]?.slot;
  if (slot) return isGift ? null : UserCoins.updateOne({ userId }, { $set: { [slot]: wornItem(item) } });
  if (item.kind === "streakShield") return UserCoins.updateOne({ userId }, { $inc: { streakShields: item.amount } }, { upsert: true });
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
  await UserCoins.updateOne({ userId }, { $set: { [slot]: equipped ? wornItem(item) : null } }, { upsert: true });
  return { item, equipped };
}

const listCosmetics = (userId) => ShopPurchase.find({ guildId: GLOBAL_SHOP, userId, kind: { $in: Object.keys(KINDS).filter((kind) => KINDS[kind].slot) } })
  .sort({ createdAt: -1 }).lean();

/** Nome com o emblema e o título equipados. */
const decorateName = (user, name) => [badgeEmoji(user?.badge), `**${name}**`, user?.title?.name && `*${user.title.name}*`].filter(Boolean).join(" ");

module.exports = {
  GLOBAL_SHOP, KINDS, RARITIES, SECTIONS, decorateName, deliverGlobal, describeKind, findGlobalProblem, groupByRarity, listCosmetics, parseKind, rarityOf, toggleEquipped,
};
