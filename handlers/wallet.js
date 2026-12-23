/** Débito de King Coins que nunca deixa o saldo negativo. */
const UserCoins = require("../databases/kingcoin");

/** O saldo é conferido na própria gravação. Devolve o documento atualizado, ou null sem saldo. */
const spendCoins = (userId, amount) => UserCoins.findOneAndUpdate(
  { userId, coins: { $gte: amount } },
  { $inc: { coins: -amount } },
  { returnDocument: "after" },
).lean();

const refundCoins = (userId, amount) => UserCoins.updateOne({ userId }, { $inc: { coins: amount } });

/** Credita quem vendeu, mesmo que a pessoa ainda não tenha carteira. */
const payCoins = (userId, amount) => UserCoins.updateOne(
  { userId },
  { $inc: { coins: amount }, $setOnInsert: { totalEarned: amount } },
  { upsert: true },
);

module.exports = { payCoins, refundCoins, spendCoins };
