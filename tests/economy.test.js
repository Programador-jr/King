const assert = require("node:assert/strict");
const { beforeEach, test } = require("node:test");
const { PermissionsBitField } = require("discord.js");
require("../handlers/discordCompat");
const economy = require("../botconfig/economy.json");
const EconomyDaily = require("../databases/economyDaily");
const UserCoins = require("../databases/kingcoin");
const { ShopItem, ShopPurchase } = require("../databases/shop");
const { calculateMultiplier } = require("../commands/Cassino/minas");
const { endCasinoSession, registerCasinoSession } = require("../handlers/casinoUtils");
const { dayKey, getCasinoLimitReached, questsOfDay } = require("../handlers/economyProgress");
const { buyItem, parseItem } = require("../handlers/shop");

const GUILD_ID = "123456789012345678";
const lean = (value) => ({ lean: async () => value });
let state;

// Uma carteira, um item e as compras em memória, com as mesmas condições dos filtros do código.
Object.assign(UserCoins, {
  findOneAndUpdate: ({ coins }, { $inc }) => lean(state.coins >= coins.$gte ? { coins: (state.coins += $inc.coins) } : null),
  updateOne: async (_filter, { $inc }) => { state.coins += $inc.coins; },
});
Object.assign(ShopItem, {
  findOne: () => lean(state.item && { ...state.item }),
  updateOne: async ({ stock }, { $inc }) => {
    if (stock.$gte && state.item.stock < stock.$gte) return { modifiedCount: 0 };
    state.item.stock += $inc.stock;
    return { modifiedCount: 1 };
  },
});
Object.assign(ShopPurchase, {
  create: async (data) => { const record = { ...data, _id: state.purchases.length }; state.purchases.push(record); return record; },
  deleteOne: async ({ _id }) => { state.purchases = state.purchases.filter((item) => item._id !== _id); },
});

function createRole(id, { position = 1, permissions = 0n, editable = true } = {}) {
  return { id, name: id, position, editable, permissions: new PermissionsBitField(permissions) };
}

function createMember({ id = "membro", highest = 5, permissions = PermissionsBitField.Flags.ManageRoles } = {}) {
  const roles = [
    createRole("vip"),
    createRole("alto", { position: 9 }),
    createRole("preso", { editable: false }),
    createRole("mod", { permissions: PermissionsBitField.Flags.BanMembers }),
    createRole(GUILD_ID),
  ];
  const guild = { id: GUILD_ID, ownerId: "dono", roles: { cache: new Map(roles.map((role) => [role.id, role])) }, channels: { cache: new Map() } };
  const owned = new Map();
  return {
    id, guild, user: { id, tag: id }, permissions: new PermissionsBitField(permissions),
    roles: {
      cache: owned,
      highest: { comparePositionTo: (role) => highest - role.position },
      add: async (roleId) => { if (state.addFails) throw new Error("Missing Permissions"); owned.set(roleId, {}); },
    },
  };
}

const client = { settings: { get: () => null } };

beforeEach(() => {
  state = { coins: 100, purchases: [], addFails: false, item: { _id: 1, number: 1, name: "VIP", price: 60, roleId: "vip", stock: 2 } };
});

test("a compra desconta o preço, baixa o estoque e entrega o cargo", async () => {
  const member = createMember();
  assert.equal((await buyItem(client, member, 1)).balance, 40);
  assert.ok(member.roles.cache.has("vip"));
  assert.equal(state.item.stock, 1);
  assert.equal(state.purchases.length, 1);
  assert.match((await buyItem(client, member, 1)).error, /já tem este cargo/);
  assert.equal(state.coins, 40);
});

test("se o cargo não puder ser entregue, tudo é devolvido", async (t) => {
  t.mock.method(console, "error", () => {});
  state.addFails = true;
  assert.match((await buyItem(client, createMember(), 1)).error, /foram devolvidas/);
  assert.deepEqual([state.coins, state.item.stock, state.purchases.length], [100, 2, 0]);
});

test("sem saldo, sem estoque ou no meio de uma rodada, nada é cobrado", async () => {
  state.coins = 59;
  assert.match((await buyItem(client, createMember(), 1)).error, /Saldo insuficiente/);
  assert.equal(state.item.stock, 2);
  state.coins = 100;
  state.item.stock = 0;
  assert.match((await buyItem(client, createMember(), 1)).error, /esgotado/);
  state.item.stock = null;
  registerCasinoSession("membro", "blackjack");
  assert.match((await buyItem(client, createMember(), 1)).error, /Termine sua rodada/);
  endCasinoSession("membro");
  assert.equal(state.coins, 100);
});

test("dois cliques juntos compram uma vez só", async () => {
  state.coins = 1000;
  const member = createMember();
  const results = await Promise.all([buyItem(client, member, 1), buyItem(client, member, 1)]);
  assert.equal(results.filter(({ error }) => !error).length, 1);
  assert.equal(state.coins, 940);
});

test("um cargo que ganhou poderes depois de anunciado deixa de ser vendido", async () => {
  state.item.roleId = "mod";
  assert.match((await buyItem(client, createMember(), 1)).error, /moderação/);
  assert.equal(state.coins, 100);
});

test("o painel só aceita cargos que quem configura poderia entregar", () => {
  const member = createMember();
  const parse = (roleId, seller = member) => parseItem(member.guild, seller, { name: "Item", price: "10", roleId });
  assert.equal(parse("vip").item.roleId, "vip");
  for (const roleId of ["mod", "preso", "alto", GUILD_ID, "inexistente"]) assert.ok(parse(roleId).error, roleId);
  assert.ok(parse("vip", createMember({ permissions: PermissionsBitField.Flags.ManageGuild })).error);
  assert.equal(parse("alto", createMember({ id: "dono" })).item.roleId, "alto");
});

test("preço e estoque inválidos são recusados", () => {
  const { guild, ...member } = createMember();
  const parse = (body) => parseItem(guild, member, { name: "Item", price: "10", ...body });
  assert.equal(parse({ stock: "" }).item.stock, null);
  assert.equal(parse({ stock: "0" }).item.stock, 0);
  for (const body of [{ price: "0" }, { price: "-5" }, { price: "1.5" }, { price: "1e3" }, { price: "" }, { stock: "-1" }, { name: " " }]) {
    assert.ok(parse(body).error, JSON.stringify(body));
  }
});

test("as missões mudam de um dia para o outro e o dia vira no horário de Brasília", () => {
  const today = questsOfDay("2026-12-22");
  assert.equal(new Set(today).size, economy.questsPerDay);
  assert.deepEqual(questsOfDay("2026-12-22"), today);
  assert.notDeepEqual(questsOfDay("2026-12-23"), today);
  assert.equal(dayKey(new Date("2026-12-23T02:59:00Z")), "2026-12-22");
  assert.equal(dayKey(new Date("2026-12-23T03:00:00Z")), "2026-12-23");
});

test("missões e conquistas usam contadores que existem no banco", () => {
  for (const { counter } of economy.quests) assert.ok(EconomyDaily.schema.path(counter), counter);
  for (const { stat } of economy.achievements) assert.ok(UserCoins.schema.path(`stats.${stat}`), stat);
});

test("o limite do cassino vale por rodadas e por lucro", async () => {
  const { maxRoundsPerDay, maxProfitPerDay } = economy.casino;
  const check = (today) => { EconomyDaily.findOne = () => lean(today); return getCasinoLimitReached("x"); };
  assert.equal(await check(null), null);
  assert.equal(await check({ casinoRounds: maxRoundsPerDay - 1, casinoProfit: maxProfitPerDay - 1 }), null);
  assert.equal(await check({ casinoRounds: maxRoundsPerDay, casinoProfit: 0 }), "rounds");
  assert.equal(await check({ casinoRounds: 1, casinoProfit: maxProfitPerDay }), "profit");
});

test("o Minas nunca devolve em média mais do que foi apostado", () => {
  for (const size of [3, 4, 5]) {
    const tiles = size * size;
    for (let mines = 1; mines < tiles; mines += 1) {
      let chance = 1;
      for (let opened = 1; opened <= tiles - mines; opened += 1) {
        chance *= (tiles - mines - opened + 1) / (tiles - opened + 1);
        const multiplier = calculateMultiplier(mines, opened, size);
        assert.ok(multiplier >= 1 && multiplier <= 1000);
        assert.ok(multiplier * chance <= 0.9601, `${size}x${size}, ${mines} minas, ${opened} casas`);
      }
    }
  }
});
