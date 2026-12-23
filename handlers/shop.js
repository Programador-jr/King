/** Loja do servidor: itens e cargos pagos com King Coins. */
const { MessageEmbed, PermissionFlagsBits } = require("discord.js");
const ee = require("../botconfig/embed.json");
const { ShopItem, ShopPurchase } = require("../databases/shop");
const { getActiveCasinoSession } = require("./casinoUtils");
const { coins } = require("./economyProgress");
const { refundCoins, spendCoins } = require("./wallet");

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

const integer = (value) => (/^\d{1,12}$/.test(String(value ?? "").trim()) ? Number(value) : NaN);

/** Valida o formulário do painel. Devolve { item } ou { error }. */
function parseItem(guild, seller, body = {}) {
  const name = String(body.name || "").trim().slice(0, 80);
  if (!name) return { error: "Informe o nome do item." };
  const price = integer(body.price);
  if (!(price >= 1 && price <= MAX_PRICE)) return { error: "O preço precisa ser um número inteiro entre 1 e 1 bilhão." };
  const hasStock = String(body.stock ?? "").trim() !== "";
  const stock = hasStock ? integer(body.stock) : null;
  if (hasStock && !(stock <= MAX_STOCK)) return { error: "O estoque precisa ser um número inteiro de até 1 milhão, ou ficar vazio." };
  const roleId = String(body.roleId || "").trim() || null;
  const problem = roleId && findRoleProblem(guild, roleId, seller);
  if (problem) return { error: problem };
  return { item: { name, description: String(body.description || "").trim().slice(0, 200), price, stock, roleId } };
}

const listItems = (guildId) => ShopItem.find({ guildId }).sort({ number: 1 }).lean();
const deleteItem = (guildId, number) => ShopItem.deleteOne({ guildId, number });
const updateItem = (guildId, number, item) => ShopItem.findOneAndUpdate({ guildId, number }, { $set: item }, { returnDocument: "after" }).lean();

/** Devolve o item criado, ou null quando a loja está cheia. */
async function createItem(guildId, item) {
  for (let attempt = 0; ; attempt += 1) {
    const items = await listItems(guildId);
    if (items.length >= MAX_ITEMS) return null;
    try {
      const created = await ShopItem.create({ ...item, guildId, number: (items.at(-1)?.number || 0) + 1 });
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
        { name: "Entrega", value: item.roleId ? `Cargo <@&${item.roleId}> entregue pelo bot` : "Feita pela equipe", inline: false },
      )
      .setTimestamp()],
  }).catch(() => {});
}

async function purchase(client, member, number) {
  const { guild, user } = member;
  // A aposta só é descontada no fim da rodada; gastar no meio deixaria o saldo negativo.
  if (getActiveCasinoSession(user.id)) return { error: "Termine sua rodada no cassino antes de comprar." };
  const item = await ShopItem.findOne({ guildId: guild.id, number }).lean();
  if (!item) return { error: "Este item não existe na loja." };
  if (item.roleId) {
    if (member.roles.cache.has(item.roleId)) return { error: "Você já tem este cargo." };
    const problem = findRoleProblem(guild, item.roleId);
    if (problem) return { error: `${problem} Avise a equipe do servidor.` };
  }

  const limited = item.stock !== null;
  if (limited) {
    const reserved = await ShopItem.updateOne({ _id: item._id, stock: { $gte: 1 } }, { $inc: { stock: -1 } });
    if (!reserved.modifiedCount) return { error: "Este item está esgotado." };
  }

  let wallet = null;
  let record = null;
  try {
    wallet = await spendCoins(user.id, item.price);
    if (wallet) {
      record = await ShopPurchase.create({
        guildId: guild.id, userId: user.id, itemNumber: item.number, name: item.name, price: item.price, roleId: item.roleId,
      });
      if (item.roleId) await member.roles.add(item.roleId, `Compra na loja: item #${item.number}`);
      await sendPurchaseLog(client, guild, user, item);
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
  ].filter(Boolean);
  const failed = (await Promise.allSettled(undo)).filter(({ status }) => status === "rejected");
  if (failed.length) console.error(`[Loja] Falha ao desfazer a compra de ${user.id}:`, failed.map(({ reason }) => reason?.message));
  if (!wallet) return { error: `Saldo insuficiente. Este item custa ${coins(item.price)}.` };
  return { error: failed.length ? "Não consegui entregar o item. Avise a equipe do bot para conferir seu saldo." : "Não consegui entregar o item. Suas moedas foram devolvidas." };
}

/** Uma compra por vez por pessoa: dois cliques não pagam duas vezes pelo mesmo cargo. */
async function buyItem(client, member, number) {
  if (buying.has(member.id)) return { error: "Sua compra anterior ainda está sendo processada." };
  buying.add(member.id);
  try {
    return await purchase(client, member, number);
  } finally {
    buying.delete(member.id);
  }
}

/** Itens comprados neste servidor, agrupados, do mais recente ao mais antigo. */
const listInventory = (guildId, userId) => ShopPurchase.aggregate([
  { $match: { guildId, userId } },
  { $group: { _id: { number: "$itemNumber", name: "$name" }, amount: { $sum: 1 }, lastAt: { $max: "$createdAt" } } },
  { $sort: { lastAt: -1 } },
  { $limit: 25 },
]);

module.exports = { MAX_ITEMS, buyItem, createItem, deleteItem, findRoleProblem, listInventory, listItems, parseItem, updateItem };
