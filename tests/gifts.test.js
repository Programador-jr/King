const assert = require("node:assert/strict");
const { beforeEach, test } = require("node:test");
require("../handlers/discordCompat");
const BotBan = require("../databases/botBan");
const EconomyDaily = require("../databases/economyDaily");
const UserCoins = require("../databases/kingcoin");
const { ShopItem, ShopPurchase } = require("../databases/shop");
const { endCasinoSession, registerCasinoSession } = require("../handlers/casinoUtils");
const { parseGift, sendGift } = require("../handlers/gifts");
const { suggestPeople } = require("../handlers/profile");

const ANA = "200000000000000001";
const BOT = "200000000000000002";
const TITLE = { code: { isGlobal: true, number: 1 } };
const lean = (value) => ({ lean: async () => value });
let wallets;
let purchases;
let messages;
let banned;
let failFor;
let senders = 0;
let sender;

// Carteiras em memória, com as mesmas condições dos filtros do código.
const change = ({ userId, coins }, { $inc = {}, $set = {}, $setOnInsert = {} }, { upsert } = {}) => {
  if (userId === failFor) throw new Error("banco fora do ar");
  let wallet = wallets.get(userId);
  if (!wallet && !upsert) return null;
  if (!wallet) wallets.set(userId, wallet = { userId, coins: 0, ...$setOnInsert });
  if (coins && wallet.coins < coins.$gte) return null;
  for (const [key, value] of Object.entries($inc)) wallet[key] = (wallet[key] || 0) + value;
  return Object.assign(wallet, $set);
};
Object.assign(UserCoins, {
  findOne: ({ userId }) => lean(wallets.get(userId) || null),
  findOneAndUpdate: (...args) => ({ lean: async () => { const wallet = change(...args); return wallet && { ...wallet }; } }),
  updateOne: async (...args) => { change(...args); return { modifiedCount: 1 }; },
});
Object.assign(ShopItem, { findOne: () => lean({ _id: 1, guildId: "global", number: 1, name: "Lenda", price: 30, kind: "title", stock: null }) });
Object.assign(ShopPurchase, {
  create: async (data) => { purchases.push(data); return data; },
  exists: async ({ userId }) => purchases.some((item) => item.userId === userId),
  deleteOne: async () => { purchases.pop(); },
});
BotBan.findOne = () => lean(banned ? { userId: ANA } : null);
EconomyDaily.findOne = () => lean(null);

const people = new Map([
  [ANA, { id: ANA, username: "ana", send: async (message) => { if (!messages) throw new Error("fechada"); messages.push(message.embeds[0].toJSON()); } }],
  [BOT, { id: BOT, username: "bot", bot: true }],
]);
const client = { users: { cache: people, fetch: async () => { throw new Error("desconhecido"); } } };

beforeEach(() => {
  // Uma pessoa nova por teste: há um intervalo entre os presentes de quem envia.
  const id = `10000000000000000${senders += 1}`;
  sender = { id, username: "bia" };
  wallets = new Map([[id, { userId: id, coins: 100 }]]);
  purchases = [];
  messages = [];
  banned = false;
  failFor = null;
});

test("o presente pode ser uma quantia ou um item global", () => {
  assert.deepEqual(parseGift("5.000"), { amount: 5000 });
  assert.deepEqual(parseGift("g3"), { code: { isGlobal: true, number: 3 } });
  for (const text of ["0", "-5", "abc", "", undefined]) assert.equal(parseGift(text), null);
});

test("King Coins saem de quem envia, chegam a quem nunca jogou e são avisadas", async () => {
  const result = await sendGift(client, sender, ANA, { amount: 40 });
  assert.deepEqual([result.balance, result.notified], [60, true]);
  assert.equal(wallets.get(ANA).coins, 40);
  assert.match(messages[0].description, /bia.*40/);
  assert.match((await sendGift(client, sender, ANA, { amount: 1 })).error, /Espere/);
});

test("um item vai para quem recebe, sem trocar o que a pessoa usa", async () => {
  wallets.set(ANA, { userId: ANA, coins: 0, title: { name: "Antigo" } });
  const { balance } = await sendGift(client, sender, ANA, TITLE);
  assert.equal(balance, 70);
  assert.equal(purchases[0].userId, ANA);
  assert.equal(purchases[0].giftedBy, sender.id);
  assert.equal(wallets.get(ANA).title.name, "Antigo");
  assert.match(messages[0].description, /Lenda/);
  assert.match(messages[0].description, /G1/);
});

test("ninguém paga por um item que a pessoa já tem", async () => {
  purchases.push({ userId: ANA });
  assert.match((await sendGift(client, sender, ANA, TITLE)).error, /Esta pessoa já tem/);
  assert.equal(wallets.get(sender.id).coins, 100);
  assert.equal(messages.length, 0);
});

test("com a mensagem privada fechada, o presente chega e quem enviou fica sabendo", async () => {
  messages = null;
  assert.equal((await sendGift(client, sender, ANA, { amount: 10 })).notified, false);
  assert.equal(wallets.get(ANA).coins, 10);
});

test("se o depósito falhar, as moedas voltam", async () => {
  failFor = ANA;
  await assert.rejects(sendGift(client, sender, ANA, { amount: 10 }), /banco/);
  assert.equal(wallets.get(sender.id).coins, 100);
});

test("presentes recusados não mexem no saldo", async () => {
  const refuse = async (id, gift, message) => assert.match((await sendGift(client, sender, id, gift)).error, message);
  await refuse(sender.id, { amount: 1 }, /si mesmo/);
  await refuse(BOT, { amount: 1 }, /Bots/);
  await refuse("300000000000000000", { amount: 1 }, /Não encontrei/);
  await refuse(ANA, { amount: 101 }, /Saldo insuficiente/);
  registerCasinoSession(sender.id, "minas");
  await refuse(ANA, { amount: 1 }, /cassino/);
  endCasinoSession(sender.id);
  banned = true;
  await refuse(ANA, { amount: 1 }, /não pode receber/);
  assert.equal(wallets.get(sender.id).coins, 100);
  assert.equal(messages.length, 0);
});

test("os comandos aceitam a pessoa e o presente em qualquer ordem", async () => {
  const replies = [];
  const bot = { ...client, allEmojis: { x: "x", check_mark: "ok" } };
  const message = { author: sender, mentions: { users: { first: () => people.get(ANA) } }, reply: async (payload) => { replies.push(payload); } };
  const run = (name, ...args) => require(`../commands/Economia/${name}`).run(bot, message, args);
  const last = () => replies.at(-1).embeds[0].toJSON();

  await run("pay", `<@${ANA}>`, "G1");
  assert.match(last().description, /quantia válida/);
  await run("presentear", `<@${ANA}>`);
  assert.match(last().description, /código de um item global/);
  assert.equal(wallets.get(sender.id).coins, 100);

  messages = null;
  await run("presentear", "25", `<@${ANA}>`);
  assert.match(last().title, /Presente enviado/);
  assert.deepEqual(replies.at(-1).allowedMentions.users, [ANA]);
  assert.equal(wallets.get(ANA).coins, 25);
});

test("a lista sugere primeiro quem recebeu há pouco e quem está na mesma chamada", async () => {
  const member = (id, channelId, bot = false) => [id, { id, user: { id, bot }, voice: { channelId } }];
  const guild = (id, ...members) => ({ id, memberCount: members.length, members: { cache: new Map(members) } });
  const guilds = [
    guild("1", member("eu", "voz"), member("recente"), member("dois"), member("chamada", "voz"), member("robo", "voz", true)),
    guild("2", member("eu"), member("dois"), member("um")),
  ];
  const bot = { guilds: { cache: new Map(guilds.map((item) => [item.id, item])) }, users: { cache: new Map(), fetch: async () => null } };
  const { recent, nearby } = await suggestPeople(bot, { id: "eu", guilds: [{ id: "1" }, { id: "2" }] }, ["recente", "recente"]);
  assert.deepEqual(recent.map(({ id }) => id), ["recente"]);
  assert.deepEqual(nearby.map(({ id }) => id), ["chamada", "dois", "um"]);
});
