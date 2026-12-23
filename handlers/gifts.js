/** Presentes entre pessoas: King Coins ou itens da loja global, com aviso por mensagem privada. */
const { AttachmentBuilder, MessageEmbed, escapeMarkdown } = require("discord.js");
const ee = require("../botconfig/embed.json");
const UserCoins = require("../databases/kingcoin");
const { getActiveCasinoSession } = require("./casinoUtils");
const { getBotBan } = require("./devUtils");
const { coins } = require("./economyProgress");
const { KINDS, describeKind } = require("./globalShop");
const { parseWhole } = require("./numbers");
const { getProfileCard } = require("./profile");
const { buyItem, itemCode, parseItemCode } = require("./shop");
const { refundCoins, spendCoins } = require("./wallet");

/** Cada presente manda uma mensagem privada: o intervalo evita que o bot seja usado para incomodar alguém. */
const COOLDOWN_MS = 5000;
const RECENT_GIFTS = 20;
const resting = new Set();

/** Lê "5.000" (moedas) ou "G3" (item global). Devolve { amount }, { code } ou null. */
function parseGift(text) {
  const code = parseItemCode(text);
  if (code?.isGlobal) return { code };
  const amount = parseWhole(text);
  return amount > 0 ? { amount } : null;
}

/** Quem pode receber. Devolve { recipient } ou { error }. */
async function findRecipient(client, senderId, recipientId) {
  if (recipientId === senderId) return { error: "Você não pode presentear a si mesmo." };
  const recipient = /^\d{17,20}$/.test(recipientId || "")
    ? client.users.cache.get(recipientId) || await client.users.fetch(recipientId).catch(() => null)
    : null;
  if (!recipient) return { error: "Não encontrei esta pessoa." };
  if (recipient.bot) return { error: "Bots não podem receber presentes." };
  if (await getBotBan(recipientId)) return { error: "Esta pessoa não pode receber presentes." };
  return { recipient };
}

async function sendCoins(senderId, recipientId, amount) {
  const wallet = await spendCoins(senderId, amount);
  if (!wallet) {
    const balance = (await UserCoins.findOne({ userId: senderId }).lean())?.coins || 0;
    return { error: `Saldo insuficiente. Você tem ${coins(balance)} e precisa de ${coins(amount)}.` };
  }
  try {
    const received = await UserCoins.findOneAndUpdate(
      { userId: recipientId },
      { $inc: { coins: amount }, $setOnInsert: { totalEarned: amount } },
      { upsert: true, returnDocument: "after" },
    ).lean();
    return { amount, balance: wallet.coins, recipientBalance: received.coins };
  } catch (error) {
    await refundCoins(senderId, amount);
    throw error;
  }
}

/** Avisa quem recebeu. Devolve false quando a pessoa não aceita mensagens privadas. */
async function notifyRecipient(client, sender, recipient, { amount, item, recipientBalance }) {
  const from = `**${escapeMarkdown(sender.globalName || sender.username)}**`;
  const embed = new MessageEmbed().setColor(ee.color).setTitle("Você recebeu um presente").setFooter(ee.footertext, ee.footericon);
  const files = [];
  if (item) {
    const { slot } = KINDS[item.kind];
    embed.setDescription([
      `${from} enviou **${escapeMarkdown(item.name)}** para você.`,
      `${describeKind(item)}.`,
      slot && `Para usar, envie \`/economia equipar\` com o código \`${itemCode(item)}\` ou abra o seu perfil no painel.`,
    ].filter(Boolean).join("\n"));
    const card = slot && await getProfileCard(client, recipient.id, { [slot]: item }).catch(() => null);
    if (card) {
      files.push(new AttachmentBuilder(card, { name: "presente.webp" }));
      embed.addField("Como fica no seu perfil", "Veja na imagem abaixo.").setImage("attachment://presente.webp");
    }
  } else {
    embed.setDescription(`${from} enviou ${coins(amount)} para você.`).addField("Seu novo saldo", coins(recipientBalance));
  }
  return recipient.send({ embeds: [embed], files }).then(() => true, () => false);
}

/** Envia { amount } ou { code }. Devolve { recipient, amount | item, balance, notified } ou { error }. */
async function sendGift(client, sender, recipientId, gift) {
  if (resting.has(sender.id)) return { error: "Espere alguns segundos entre um presente e outro." };
  // A aposta só é descontada no fim da rodada; gastar no meio deixaria o saldo negativo.
  if (getActiveCasinoSession(sender.id)) return { error: "Termine sua rodada no cassino antes de enviar um presente." };
  resting.add(sender.id);
  let sent = false;
  try {
    const { recipient, error } = await findRecipient(client, sender.id, recipientId);
    if (error) return { error };
    const result = gift.code
      ? await buyItem(client, { id: sender.id, user: sender }, gift.code, recipientId)
      : await sendCoins(sender.id, recipientId, gift.amount);
    if (result.error) return result;
    sent = true;
    await UserCoins.updateOne({ userId: sender.id }, { $push: { recentGifts: { $each: [recipientId], $position: 0, $slice: RECENT_GIFTS } } })
      .catch((error) => console.error("[Presentes] Falha ao guardar a pessoa recente:", error?.message || error));
    return { ...result, recipient, notified: await notifyRecipient(client, sender, recipient, result) };
  } finally {
    if (sent) setTimeout(() => resting.delete(sender.id), COOLDOWN_MS).unref();
    else resting.delete(sender.id);
  }
}

module.exports = { findRecipient, parseGift, sendGift };
