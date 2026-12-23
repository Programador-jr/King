const assert = require("node:assert/strict");
const { existsSync } = require("node:fs");
const path = require("node:path");
const { beforeEach, test } = require("node:test");
const { PermissionsBitField } = require("discord.js");
require("../handlers/discordCompat");
const economy = require("../botconfig/economy.json");
const EconomyDaily = require("../databases/economyDaily");
const CasinoHistory = require("../databases/casinoHistory");
const UserCoins = require("../databases/kingcoin");
const { ShopItem, ShopPurchase } = require("../databases/shop");
const { calculateMultiplier } = require("../commands/Cassino/minas");
const { endCasinoSession, parseBet, registerCasinoSession } = require("../handlers/casinoUtils");
const { badgeEmoji, badgeImage, syncBadgeEmojis, BADGE_ICONS } = require("../handlers/badges");
const { getAvatarSpot } = require("../handlers/banners");
const { dayKey, getCasinoLimitReached, getDailyReward, questsOfDay, recordMusicMinutes } = require("../handlers/economyProgress");
const { SECTIONS, RARITIES, deliverGlobal, groupByRarity, parseKind, rarityOf } = require("../handlers/globalShop");
const { listListeners } = require("../handlers/musicRewards");
const { formatNumber, parseWhole } = require("../handlers/numbers");
const { getDailyGoals, getGameStats } = require("../handlers/profile");
const { renderProfileCard, renderRanking } = require("../handlers/profileCard");
const { buyItem, createItem, itemCode, parseGlobalItem, parseItem, parseItemCode } = require("../handlers/shop");

const GUILD_ID = "123456789012345678";
const ROLE = { isGlobal: false, number: 1 };
const GLOBAL = { isGlobal: true, number: 1 };
const lean = (value) => ({ lean: async () => value });
let state;

// Uma carteira, um item e as compras em memória, com as mesmas condições dos filtros do código.
Object.assign(UserCoins, {
  findOneAndUpdate: ({ coins }, { $inc }) => lean(state.coins >= coins.$gte ? { coins: (state.coins += $inc.coins) } : null),
  updateOne: async ({ userId }, { $inc = {}, $set }) => {
    if (userId === "vendedor") {
      if (state.payFails) throw new Error("banco fora do ar");
      state.sellerCoins += $inc.coins;
      return;
    }
    state.coins += $inc.coins || 0;
    Object.assign(state.profile, $set, $inc.streakShields && { streakShields: $inc.streakShields });
  },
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
  exists: async ({ itemNumber }) => state.purchases.some((item) => item.itemNumber === itemNumber),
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
      remove: async (roleId) => { owned.delete(roleId); },
    },
  };
}

const client = { settings: { get: () => null } };

beforeEach(() => {
  state = {
    coins: 100, sellerCoins: 0, profile: {}, purchases: [], addFails: false, payFails: false,
    item: { _id: 1, guildId: GUILD_ID, number: 1, name: "VIP", price: 60, roleId: "vip", sellerId: "vendedor", stock: 2 },
  };
});

test("a compra desconta o preço, baixa o estoque e entrega o cargo", async () => {
  const member = createMember();
  assert.equal((await buyItem(client, member, ROLE)).balance, 40);
  assert.ok(member.roles.cache.has("vip"));
  assert.equal(state.item.stock, 1);
  assert.equal(state.sellerCoins, 60);
  assert.equal(state.purchases.length, 1);
  assert.match((await buyItem(client, member, ROLE)).error, /já tem este cargo/);
  assert.equal(state.coins, 40);
});

test("se o cargo não puder ser entregue, tudo é devolvido", async (t) => {
  t.mock.method(console, "error", () => {});
  state.addFails = true;
  assert.match((await buyItem(client, createMember(), ROLE)).error, /foram devolvidas/);
  assert.deepEqual([state.coins, state.item.stock, state.purchases.length, state.sellerCoins], [100, 2, 0, 0]);
});

test("se quem vendeu não puder ser pago, o cargo sai e tudo é devolvido", async (t) => {
  t.mock.method(console, "error", () => {});
  state.payFails = true;
  const member = createMember();
  assert.match((await buyItem(client, member, ROLE)).error, /foram devolvidas/);
  assert.equal(member.roles.cache.size, 0);
  assert.deepEqual([state.coins, state.item.stock, state.purchases.length, state.sellerCoins], [100, 2, 0, 0]);
});

test("ninguém compra o próprio cargo", async () => {
  assert.match((await buyItem(client, createMember({ id: "vendedor" }), ROLE)).error, /voltariam para você/);
  assert.equal(state.coins, 100);
});

test("um título global é equipado na compra e não é vendido duas vezes", async () => {
  state.item = { _id: 2, guildId: "global", number: 1, name: "Lenda", price: 30, kind: "title", stock: null, sellerId: null, roleId: null };
  const member = createMember();
  assert.equal((await buyItem(client, member, GLOBAL)).balance, 70);
  assert.equal(state.profile.title.name, "Lenda");
  assert.match((await buyItem(client, member, GLOBAL)).error, /já tem este item/);
  assert.equal(state.coins, 70);
  assert.equal(member.roles.cache.size, 0);
});

test("um banner comprado vai para o perfil com a imagem", async () => {
  Object.assign(state.item, { guildId: "global", kind: "banner", image: "/banners/aurora.svg", roleId: null, sellerId: null });
  // Pela web não há membro do servidor, só a pessoa.
  const { error } = await buyItem(client, { id: "membro", user: { id: "membro", tag: "membro" } }, GLOBAL);
  assert.equal(error, undefined);
  assert.equal(state.profile.banner.image, "/banners/aurora.svg");
});

test("a loja global não tem limite, e o comando divide a lista sem perder itens", async (t) => {
  const items = Array.from({ length: 200 }, (_, index) => ({ guildId: "global", number: index + 1, kind: "banner", name: `Banner ${index + 1} ${"x".repeat(35)}`, price: 1000, stock: null }));
  t.mock.method(ShopItem, "find", ({ guildId }) => ({ sort: () => lean(guildId === "global" ? items : Array(25).fill({ ...items[0], guildId })) }));
  t.mock.method(ShopPurchase, "findOne", () => ({ sort: () => lean(null) }));
  t.mock.method(ShopItem, "create", async (item) => ({ toObject: () => item }));
  assert.equal((await createItem("global", { name: "Mais um" })).number, 201);
  assert.equal(await createItem(GUILD_ID, { name: "Mais um" }), null);

  // O menu abre cada seção em quantas páginas precisar.
  let onSelect;
  const seen = [];
  const reply = async ({ components }) => {
    seen.push(...components[0].toJSON().components[0].options.map(({ value }) => value));
    return { createMessageComponentCollector: () => ({ on: (event, handler) => { if (event === "collect") onSelect = handler; } }) };
  };
  await require("../commands/Economia/loja").run(client, { author: { id: "membro" }, guild: { id: GUILD_ID, name: "Reino" }, reply });
  assert.ok(seen.includes("cargos-0"));
  const texts = [];
  for (const value of seen) {
    await onSelect({ values: [value], user: { id: "membro" }, update: async ({ embeds }) => { texts.push(embeds[0].toJSON().description); } });
  }
  for (const text of texts) assert.ok(text.length <= 4096);
  for (const { number, name } of items) assert.ok(texts.join("\n").includes(`\`G${number}\` ${name}: **1.000**`), name);
});

test("os banners épicos emolduram a foto", () => {
  const image = "/banners/epico-cripta.webp";
  assert.equal(parseKind("banner", { image }).fields.image, image);
  assert.ok(getAvatarSpot(image).size > 0);
  assert.equal(getAvatarSpot("/banners/aurora.svg"), null);
  assert.equal(getAvatarSpot(undefined), null);
});

test("todo emblema tem arte, e o Discord só recebe as que faltam", async () => {
  for (const icon of Object.keys(BADGE_ICONS)) assert.ok(existsSync(path.join(__dirname, "../dashboard/public", badgeImage({ icon }))), icon);
  assert.equal(badgeEmoji({ icon: "helm" }), "🪖");
  const created = [];
  const emojis = {
    fetch: async () => new Map([["1", { id: "1", name: "king_crown" }]]),
    create: async ({ name }) => { created.push(name); return { id: "2", name }; },
  };
  await syncBadgeEmojis({ application: { emojis } });
  assert.equal(created.length, Object.keys(BADGE_ICONS).length - 1);
  assert.equal(badgeEmoji({ icon: "crown", emoji: "👑" }), "<:king_crown:1>");
  assert.equal(badgeEmoji({ icon: "shield-alt" }), "<:king_shield_alt:2>");
  assert.equal(badgeEmoji({ icon: "crown", emoji: "<:meu:123456789012345678>" }), "<:meu:123456789012345678>");
  assert.match(badgeImage({ emoji: "<:meu:123456789012345678>" }), /^https:\/\/cdn\.discordapp\.com\/emojis\/123456789012345678/);
  assert.equal(badgeEmoji(null), "");
});

test("a raridade segue o preço, a não ser que tenha sido escolhida", () => {
  assert.deepEqual([1, 2000, 6000, 16000, 35000].map((price) => rarityOf({ price })), ["common", "rare", "epic", "legendary", "mythic"]);
  assert.equal(rarityOf({ price: 1, rarity: "mythic" }), "mythic");
  const groups = groupByRarity([{ price: 10 }, { price: 40000 }, { price: 50000 }]);
  assert.deepEqual(groups.map(({ id, items }) => [id, items.map(({ price }) => price)]), [["mythic", [50000, 40000]], ["common", [10]]]);
  // Todo tipo cai em uma seção, e só uma.
  for (const item of [{ kind: "title" }, { kind: "badge" }, { kind: "banner", image: "/banners/aurora.svg" }, { kind: "banner", image: "/banners/epico-cripta.webp" }, { kind: "streakShield" }, { kind: "casinoRounds" }]) {
    assert.equal(SECTIONS.filter(({ has }) => has(item)).length, 1, JSON.stringify(item));
  }
});

test("os minutos de música pagam até o limite do dia", async (t) => {
  const { coinsPerMinute, maxMinutesPerDay } = economy.music;
  let minutes = maxMinutesPerDay - 3;
  t.mock.method(EconomyDaily, "findOneAndUpdate", (_filter, { $inc }) => lean({ musicMinutes: (minutes += $inc.musicMinutes), day: dayKey(), claimedQuests: economy.quests.map(({ id }) => id) }));
  t.mock.method(UserCoins, "findOne", () => lean({ stats: {} }));
  assert.equal(await recordMusicMinutes("membro", 5), 3 * coinsPerMinute);
  assert.equal(await recordMusicMinutes("membro", 5), 0);
  assert.equal(state.coins, 100 + 3 * coinsPerMinute);
});

test("só ganha minutos quem está mesmo ouvindo", () => {
  const member = (id, voice = {}, bot = false) => [id, { id, user: { bot }, voice }];
  const channel = (id, ...members) => [id, { id, members: new Map(members) }];
  const guild = { afkChannelId: "ausentes", channels: { cache: new Map([
    channel("sala", member("ouvinte"), member("surdo", { selfDeaf: true }), member("robo", {}, true)), channel("ausentes", member("dorminhoco")),
  ]) } };
  const player = (voiceChannelId, extra) => ({ guildId: "g", voiceChannelId, playing: true, paused: false, queue: { current: {} }, ...extra });
  const listen = (...players) => [...listListeners({ guilds: { cache: new Map([["g", guild]]) }, lavalink: { manager: { players: new Map(players.entries()) } } })];
  assert.deepEqual(listen(player("sala")), ["ouvinte"]);
  assert.deepEqual(listen(player("ausentes"), player("sala", { paused: true }), player("sala", { queue: {} })), []);
  assert.deepEqual([...listListeners({ guilds: { cache: new Map() } })], []);
});

test("os cartões são desenhados com e sem carteira, moldura e emblema", async (t) => {
  t.mock.method(globalThis, "fetch", async () => { throw new Error("sem rede"); });
  const avatar = "https://cdn.discordapp.com/embed/avatars/0.png";
  const wallet = { coins: 10, badge: { icon: "helm", name: "Elmo" }, title: { name: "Realeza" }, banner: { image: "/banners/epico-cripta.webp" } };
  const isWebp = (buffer) => buffer.subarray(8, 12).toString() === "WEBP";
  assert.ok(isWebp(await renderProfileCard({ name: "x".repeat(80), avatar, wallet, position: 1 })));
  assert.ok(isWebp(await renderProfileCard({ name: "Rei", avatar, wallet: null, position: null })));
  // Uma imagem externa fora do ar não derruba o ranking.
  const broken = { ...wallet, banner: { image: "https://example.com/a.png" } };
  assert.ok(isWebp(await renderRanking({ title: "Ranking", subtitle: "1", rows: [{ name: "Rei", avatar, wallet, position: 1 }, { name: "Rei", avatar, wallet: broken, position: 2, isMe: true }] })));
});

test("5.000 vale cinco mil, e valores ambíguos são recusados", () => {
  assert.equal(formatNumber(5000), "5.000");
  for (const text of ["5000", "5.000", "5,000", " 5.000 "]) assert.equal(parseWhole(text), 5000, text);
  assert.equal(parseWhole("1.250.000"), 1250000);
  assert.equal(parseWhole("0"), 0);
  for (const text of ["", null, undefined, "5.00", "5,50", "1.5", "50.00.000", "1.000,000", "0.500", "-5", "1e3", "99999999999999999999"]) assert.ok(Number.isNaN(parseWhole(text)), String(text));
  assert.equal(parseBet("5.000", 100), 5000);
  assert.equal(parseBet("tudo", 750), 750);
  assert.equal(parseBet("0"), null);
  assert.equal(parseItem(createMember().guild, createMember(), { name: "VIP", roleId: "vip", price: "5.000", stock: "1.000" }).item.price, 5000);
});

test("os jogos mais jogados juntam o cassino e os jogos sem aposta", async (t) => {
  let pipeline;
  t.mock.method(CasinoHistory, "aggregate", async (stages) => {
    pipeline = stages;
    return [{ _id: "slots", rounds: 4, wins: 1, bet: 400, net: -150, best: 90 }, { _id: "minas", rounds: 10, wins: 6, bet: 900, net: 200, best: 300 }];
  });
  const { games, casino } = await getGameStats("membro", { stats: { games: { ppt: 7, jogodavelha: 0 } } });
  assert.equal(pipeline[0].$match.userId, "membro");
  assert.deepEqual(games.map(({ label, rounds, wins }) => [label, rounds, wins]), [["Minas", 10, 6], ["Pedra, papel e tesoura", 7, undefined], ["Caça-níqueis", 4, 1]]);
  assert.deepEqual(casino, { rounds: 14, wins: 7, bet: 1300, net: 50, best: 300 });

  t.mock.method(CasinoHistory, "aggregate", async () => []);
  assert.deepEqual(await getGameStats("membro", null), { games: [], casino: { rounds: 0, wins: 0, bet: 0, net: 0, best: 0 } });
});

test("as metas do perfil não passam do total e as já pagas aparecem concluídas", async (t) => {
  const [first, second] = questsOfDay();
  t.mock.method(EconomyDaily, "findOne", () => lean({ casinoRounds: 3, [first.counter]: 999, claimedQuests: [second.id], extraRounds: 20 }));
  const { quests, casino } = await getDailyGoals("membro");
  assert.deepEqual([quests[0].current, quests[0].done], [first.goal, false]);
  assert.deepEqual([quests[1].current, quests[1].done], [second.goal, true]);
  assert.equal(casino.maxRounds, economy.casino.maxRoundsPerDay + 20);
});

test("a proteção de sequência entra na carteira", async () => {
  await deliverGlobal("membro", { kind: "streakShield", amount: 3 });
  assert.equal(state.profile.streakShields, 3);
  await assert.rejects(async () => deliverGlobal("membro", { kind: "outro" }), /desconhecido/);
});

test("os códigos separam a loja global da loja do servidor", () => {
  assert.deepEqual(parseItemCode("3"), { isGlobal: false, number: 3 });
  assert.deepEqual(parseItemCode("#g12"), { isGlobal: true, number: 12 });
  for (const text of ["", "G", "abc", "3x", "1234567", null]) assert.equal(parseItemCode(text), null);
  assert.equal(itemCode({ guildId: "global", number: 2 }), "G2");
  assert.equal(itemCode({ guildId: GUILD_ID, number: 2 }), "2");
});

test("itens globais inválidos são recusados", () => {
  const body = { name: "Item", price: "10" };
  assert.equal(parseGlobalItem("title", body).item.kind, "title");
  assert.equal(parseGlobalItem("casinoRounds", { ...body, amount: "20" }).item.amount, 20);
  assert.ok(parseGlobalItem("title", { ...body, price: "0" }).error);
  for (const kind of ["", "constructor", "cargo"]) assert.ok(parseGlobalItem(kind, body).error, kind);
  for (const amount of ["", "0", "-1", "1.5", "9999"]) assert.ok(parseKind("casinoRounds", { amount }).error, amount);
  for (const emoji of ["a", "👑", "<script>", "<:king:123456789012345678> a"]) assert.ok(parseKind("badge", { emoji, icon: "crown" }).error, emoji);
  for (const emoji of ["<:king:123456789012345678>", "<a:king:123456789012345678>"]) assert.equal(parseKind("badge", { emoji, icon: "crown" }).fields.emoji, emoji);
  assert.equal(parseKind("badge", { emoji: "", icon: "crown" }).fields.emoji, null);
  assert.ok(parseKind("badge", { icon: "crown", rarity: "constructor" }).error);
  assert.ok(parseKind("badge", { icon: "crown evil" }).error);
  for (const image of ["/banners/aurora.svg", "https://example.com/a.png"]) assert.equal(parseKind("banner", { image }).fields.image, image);
  for (const image of ["", "http://example.com/a.png", "javascript:alert(1)", "/banners/../x.svg", "https://a.b/\"x"]) assert.ok(parseKind("banner", { image }).error, image);
});

test("sem saldo, sem estoque ou no meio de uma rodada, nada é cobrado", async () => {
  state.coins = 59;
  assert.match((await buyItem(client, createMember(), ROLE)).error, /Saldo insuficiente/);
  assert.equal(state.item.stock, 2);
  state.coins = 100;
  state.item.stock = 0;
  assert.match((await buyItem(client, createMember(), ROLE)).error, /esgotado/);
  state.item.stock = null;
  registerCasinoSession("membro", "blackjack");
  assert.match((await buyItem(client, createMember(), ROLE)).error, /Termine sua rodada/);
  endCasinoSession("membro");
  assert.equal(state.coins, 100);
});

test("dois cliques juntos compram uma vez só", async () => {
  state.coins = 1000;
  const member = createMember();
  const results = await Promise.all([buyItem(client, member, ROLE), buyItem(client, member, ROLE)]);
  assert.equal(results.filter(({ error }) => !error).length, 1);
  assert.equal(state.coins, 940);
});

test("um cargo que ganhou poderes depois de anunciado deixa de ser vendido", async () => {
  state.item.roleId = "mod";
  assert.match((await buyItem(client, createMember(), ROLE)).error, /moderação/);
  assert.equal(state.coins, 100);
});

test("o painel só aceita cargos que quem configura poderia entregar", () => {
  const member = createMember();
  const parse = (roleId, seller = member) => parseItem(member.guild, seller, { name: "Item", price: "10", roleId });
  assert.equal(parse("vip").item.roleId, "vip");
  for (const roleId of ["mod", "preso", "alto", GUILD_ID, "inexistente", ""]) assert.ok(parse(roleId).error, roleId);
  assert.ok(parse("vip", createMember({ permissions: PermissionsBitField.Flags.ManageGuild })).error);
  assert.equal(parse("alto", createMember({ id: "dono" })).item.roleId, "alto");
});

test("preço e estoque inválidos são recusados", () => {
  const { guild, ...member } = createMember();
  const parse = (body) => parseItem(guild, member, { name: "Item", price: "10", roleId: "vip", ...body });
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
  assert.equal(await check({ casinoRounds: maxRoundsPerDay, extraRounds: 10, casinoProfit: 0 }), null);
  assert.equal(await check({ casinoRounds: maxRoundsPerDay + 10, extraRounds: 10, casinoProfit: 0 }), "rounds");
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

test("a recompensa diária cresce com a sequência até o limite", () => {
  const { reward, streakBonus, maxStreakBonus } = economy.daily;
  assert.equal(getDailyReward(1), reward);
  assert.equal(getDailyReward(2), reward + streakBonus);
  assert.equal(getDailyReward(500), reward + maxStreakBonus);
});

test("quem joga um pouco todo dia alcança cada raridade em um prazo razoável", () => {
  // Um dia comum: recompensa diária, duas missões médias e meia hora de música. Sem contar o cassino.
  const quest = economy.quests.reduce((sum, { reward }) => sum + reward, 0) / economy.quests.length;
  const daysTo = (price) => {
    for (let day = 1, total = 0; ; day += 1) {
      total += getDailyReward(day) + 2 * quest + 30 * economy.music.coinsPerMinute;
      if (total >= price) return day;
    }
  };
  const between = (id, min, max) => {
    const days = daysTo(RARITIES[id].from);
    assert.ok(days >= min && days <= max, `${id}: ${days} dias`);
  };
  between("rare", 2, 4);
  between("epic", 5, 10);
  between("legendary", 12, 21);
  between("mythic", 25, 40);
});
