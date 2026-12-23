/** Lojas pagas com King Coins: a de cargos de cada servidor e a global. */
const { MessageEmbed, PermissionFlagsBits } = require("discord.js");
const ee = require("../botconfig/embed.json");
const { ShopItem, ShopPurchase } = require("../databases/shop");
const { getActiveCasinoSession } = require("./casinoUtils");
const { coins } = require("./economyProgress");
const { GLOBAL_SHOP, deliverGlobal, findGlobalProblem, parseKind } = require("./globalShop");
const { parseWhole } = require("./numbers");
const { payCoins, refundCoins, spendCoins } = require("./wallet");

/** Só para os cargos de cada servidor: a loja global não tem limite. */
const MAX_ITEMS = 25;
const MAX_PRICE = 1_000_000_000;
const MAX_STOCK = 1_000_000;
/** Cargos com estas permissões não podem ser vendidos: seriam um atalho para mandar no servidor. */
const SENSITIVE_PERMISSIONS = [
  "Administrator", "ManageGuild", "ManageRoles", "ManageChannels", "ManageWebhooks", "ManageMessages",
  "ManageThreads", "ManageNicknames", "ManageEvents", "ManageGuildExpressions", "KickMembers", "BanMembers",
  "ModerateMembers", "MuteMembers", "DeafenMembers", "MoveMembers", "MentionEveryone", "ViewAuditLog",
].map((name) => PermissionFlagsBits[name]);

const buying = new Set();

/** Motivo pelo qual o cargo não pode ser vendido, ou null. Com seller, confere também quem está configurando. */
function findRoleProblem(guild, roleId, seller = null) {
  const role = guild.roles.cache.get(roleId);
  if (!role || role.id === guild.id) return "Este cargo não existe mais.";
  if (!role.editable) return "Não consigo entregar este cargo. Preciso da permissão de gerenciar cargos e de ficar acima dele na lista.";
  if (SENSITIVE_PERMISSIONS.some((permission) => role.permissions.has(permission))) {
    return "Cargos com permissões de moderação ou administração não podem ser vendidos.";
  }
  if (seller && seller.id !== guild.ownerId) {
    if (!seller.permissions.has(PermissionFlagsBits.ManageRoles)) return "Você precisa da permissão de gerenciar cargos para vender um cargo.";
    if (seller.roles.highest.comparePositionTo(role) <= 0) return "Você só pode vender cargos abaixo do seu.";
  }
  return null;
}

/** Campos comuns às duas lojas. Devolve { item } ou { error }. */
function parseBasics(body) {
  const name = String(body.name || "").trim().slice(0, 50);
  if (!name) return { error: "Informe o nome do item." };
  const price = parseWhole(body.price);
  if (!(price >= 1 && price <= MAX_PRICE)) return { error: "O preço precisa ser um número inteiro entre 1 e 1 bilhão." };
  const hasStock = String(body.stock ?? "").trim() !== "";
  const stock = hasStock ? parseWhole(body.stock) : null;
  if (hasStock && !(stock <= MAX_STOCK)) return { error: "O estoque precisa ser um número inteiro de até 1 milhão, ou ficar vazio." };
  return { item: { name, description: String(body.description || "").trim().slice(0, 200), price, stock } };
}

/** Valida um cargo à venda enviado pelo painel do servidor. */
function parseItem(guild, seller, body = {}) {
  const { item, error } = parseBasics(body);
  if (error) return { error };
  const roleId = String(body.roleId || "").trim();
  if (!roleId) return { error: "Escolha o cargo que será vendido." };
  const problem = findRoleProblem(guild, roleId, seller);
  return problem ? { error: problem } : { item: { ...item, roleId } };
}

/** Valida um item da loja global. O tipo não muda depois de criado: quem já comprou depende dele. */
function parseGlobalItem(kind, body = {}) {
  const { item, error } = parseBasics(body);
  if (error) return { error };
  const { fields, error: problem } = parseKind(kind, body);
  return problem ? { error: problem } : { item: { ...item, ...fields } };
}

/** Lê "3" (loja do servidor) ou "G3" (loja global). Devolve null se não for um código. */
function parseItemCode(text) {
  const match = String(text || "").trim().match(/^#?(g)?(\d{1,6})$/i);
  return match ? { isGlobal: Boolean(match[1]), number: Number(match[2]) } : null;
}
const itemCode = ({ guildId, number }) => `${guildId === GLOBAL_SHOP ? "G" : ""}${number}`;

const findItem = (guildId, number) => ShopItem.findOne({ guildId, number }).lean();
const listItems = (guildId) => ShopItem.find({ guildId }).sort({ number: 1 }).lean();
const deleteItem = (guildId, number) => ShopItem.deleteOne({ guildId, number });
const updateItem = (guildId, number, item) => ShopItem.findOneAndUpdate({ guildId, number }, { $set: item }, { returnDocument: "after" }).lean();

/** Devolve o item criado, ou null quando a loja do servidor está cheia. */
async function createItem(guildId, item) {
  for (let attempt = 0; ; attempt += 1) {
    const items = await listItems(guildId);
    if (guildId !== GLOBAL_SHOP && items.length >= MAX_ITEMS) return null;
    // Um número já comprado nunca volta a ser usado: é por ele que se sabe quem tem o quê.
    const lastSold = await ShopPurchase.findOne({ guildId }).sort({ itemNumber: -1 }).lean();
    try {
      const created = await ShopItem.create({ ...item, guildId, number: Math.max(items.at(-1)?.number || 0, lastSold?.itemNumber || 0) + 1 });
      return created.toObject();
    } catch (error) {
      // Dois itens criados juntos disputam o mesmo número.
      if (error?.code !== 11000 || attempt >= 3) throw error;
    }
  }
}

async function sendPurchaseLog(client, guild, user, item) {
  const channel = guild.channels.cache.get(client.settings.get(guild.id, "shopLogChannelId"));
  if (!channel?.send) return;
  await channel.send({
    embeds: [new MessageEmbed()
      .setColor(ee.color)
      .setTitle("Compra na loja")
      .addFields(
        { name: "Usuário", value: `${user.tag} (<@${user.id}>)`, inline: true },
        { name: "Item", value: `#${item.number} ${item.name}`, inline: true },
        { name: "Preço", value: coins(item.price), inline: true },
        { name: "Cargo", value: `<@&${item.roleId}>`, inline: true },
        { name: "Moedas para", value: item.sellerId ? `<@${item.sellerId}>` : "Ninguém", inline: true },
      )
      .setTimestamp()],
  }).catch(() => {});
}

/** Motivo pelo qual a pessoa não pode comprar este cargo, ou null. */
function findRoleSaleProblem({ guild, id, roles }, item) {
  if (roles.cache.has(item.roleId)) return "Você já tem este cargo.";
  if (item.sellerId === id) return "Você é quem vende este cargo: as moedas voltariam para você.";
  const problem = findRoleProblem(guild, item.roleId);
  return problem && `${problem} Avise a equipe do servidor.`;
}

async function purchase(client, member, { isGlobal, number }, recipientId) {
  const { guild, user } = member;
  const isGift = recipientId !== user.id;
  if (isGift && !isGlobal) return { error: "Só itens da loja global podem ser enviados de presente." };
  // A aposta só é descontada no fim da rodada; gastar no meio deixaria o saldo negativo.
  if (getActiveCasinoSession(user.id)) return { error: "Termine sua rodada no cassino antes de comprar." };
  const item = await findItem(isGlobal ? GLOBAL_SHOP : guild.id, number);
  if (!item) return { error: "Este item não existe na loja." };
  const problem = isGlobal ? await findGlobalProblem(recipientId, item, isGift) : findRoleSaleProblem(member, item);
  if (problem) return { error: problem };

  const limited = item.stock !== null;
  if (limited) {
    const reserved = await ShopItem.updateOne({ _id: item._id, stock: { $gte: 1 } }, { $inc: { stock: -1 } });
    if (!reserved.modifiedCount) return { error: "Este item está esgotado." };
  }

  let wallet = null;
  let record = null;
  let roleGiven = false;
  try {
    wallet = await spendCoins(user.id, item.price);
    if (wallet) {
      record = await ShopPurchase.create({
        guildId: item.guildId, userId: recipientId, itemNumber: item.number, name: item.name, price: item.price,
        roleId: item.roleId, sellerId: item.sellerId, kind: item.kind,
        emoji: item.emoji, icon: item.icon, image: item.image, giftedBy: isGift ? user.id : null,
      });
      if (isGlobal) {
        await deliverGlobal(recipientId, item, isGift);
      } else {
        await member.roles.add(item.roleId, `Compra na loja: item #${item.number}`);
        roleGiven = true;
        // Por último: assim nunca é preciso tirar moedas de quem vendeu.
        if (item.sellerId) await payCoins(item.sellerId, item.price);
        await sendPurchaseLog(client, guild, user, item);
      }
      return { item, balance: wallet.coins };
    }
  } catch (error) {
    console.error(`[Loja] Falha na compra do item #${item.number}:`, error?.message || error);
  }

  // Chegou aqui sem entregar: devolve tudo o que já tinha sido movimentado.
  const undo = [
    limited && ShopItem.updateOne({ _id: item._id, stock: { $ne: null } }, { $inc: { stock: 1 } }),
    wallet && refundCoins(user.id, item.price),
    record && ShopPurchase.deleteOne({ _id: record._id }),
    roleGiven && member.roles.remove(item.roleId, "Compra desfeita"),
  ].filter(Boolean);
  const failed = (await Promise.allSettled(undo)).filter(({ status }) => status === "rejected");
  if (failed.length) console.error(`[Loja] Falha ao desfazer a compra de ${user.id}:`, failed.map(({ reason }) => reason?.message));
  if (!wallet) return { error: `Saldo insuficiente. Este item custa ${coins(item.price)}.` };
  return { error: failed.length ? "Não consegui entregar o item. Avise a equipe do bot para conferir seu saldo." : "Não consegui entregar o item. Suas moedas foram devolvidas." };
}

/**
 * Uma compra por vez por pessoa: dois cliques não pagam duas vezes pelo mesmo cargo.
 * Itens globais só precisam de { id, user }; cargos precisam do membro do servidor.
 * Com recipientId, o item vai de presente: quem compra paga e a outra pessoa recebe.
 */
async function buyItem(client, member, code, recipientId = member.id) {
  // Quem recebe também fica reservado: duas pessoas não pagam juntas pelo mesmo presente.
  const people = new Set([member.id, recipientId]);
  if (buying.has(member.id)) return { error: "Sua compra anterior ainda está sendo processada." };
  if (buying.has(recipientId)) return { error: "Esta pessoa está recebendo outro item agora. Tente de novo em instantes." };
  people.forEach((id) => buying.add(id));
  try {
    return await purchase(client, member, code, recipientId);
  } finally {
    people.forEach((id) => buying.delete(id));
  }
}

/** Cargos comprados neste servidor, agrupados, do mais recente ao mais antigo. */
const listInventory = (guildId, userId) => ShopPurchase.aggregate([
  { $match: { guildId, userId } },
  { $group: { _id: { number: "$itemNumber", name: "$name" }, amount: { $sum: 1 }, lastAt: { $max: "$createdAt" } } },
  { $sort: { lastAt: -1 } },
  { $limit: 25 },
]);

module.exports = {
  MAX_ITEMS, buyItem, createItem, deleteItem, findItem, findRoleProblem, itemCode, listInventory, listItems,
  parseGlobalItem, parseItem, parseItemCode, updateItem,
};
