/**
 * Executa os comandos de verdade com um servidor de exemplo e guarda as respostas em dashboard/homeDemos.json.
 * A página inicial desenha essas mensagens, então rode de novo quando mudar o texto ou os botões de um destes comandos:
 *   node scripts/capture-home-demos.js
 */
const fs = require("node:fs");
const path = require("node:path");
const { Collection } = require("discord.js");
require("../handlers/discordCompat");

/** Só as consultas usadas aqui respondem algo; nada chega a um banco. */
const mongoose = require("mongoose");
const answers = new Map();
mongoose.Query.prototype.exec = async function exec() { return answers.get(`${this.model.modelName}.${this.op}`)?.(this) ?? null; };
mongoose.Query.prototype.then = function then(resolve, reject) { return this.exec().then(resolve, reject); };
mongoose.Aggregate.prototype.exec = async () => [];
const answer = (model, op, value) => answers.set(`${model.modelName}.${op}`, () => value);

const BOT = { id: "794291443454836766", username: "KING", tag: "KING#6395", displayAvatarURL: () => "" };
const createUser = (id, username) => ({ id, username, tag: username, bot: false, displayAvatarURL: () => `https://cdn.discordapp.com/embed/avatars/${Number(id.at(-1)) % 5}.png`, send: async () => ({ delete: async () => {} }) });

function createContext(author, others = []) {
  const sent = [];
  const collector = { on: () => collector, stop: () => {} };
  const send = async (payload) => { sent.push(payload); return { id: "1", edit: async () => {}, createMessageComponentCollector: () => collector }; };
  const permissions = { has: () => true };
  const guild = { id: "100000000000000000", name: "Servidor", members: { cache: new Collection() }, roles: { cache: new Collection() } };
  const createMember = (user, position) => ({ id: user.id, user, guild, permissions, manageable: true, roles: { highest: { position, comparePositionTo: () => position } } });
  [[BOT, 9], [author, 8], ...others.map((user) => [user, 1])].forEach(([user, position]) => guild.members.cache.set(user.id, createMember(user, position)));
  guild.members.me = guild.members.cache.get(BOT.id);
  guild.members.fetch = async (id) => guild.members.cache.get(id);
  guild.ownerId = author.id;
  const settings = new Map();
  const client = {
    user: BOT, allEmojis: require("../botconfig/emojis.json"), config: { prefix: "k" }, users: { cache: new Collection() }, channels: { cache: new Collection() },
    settings: { get: (_guild, key) => (key ? settings.get(key) : {}), set: () => {}, ensure: (_guild, defaults) => defaults, fetch: async () => {} },
  };
  const channel = { id: "1", send };
  const message = { author, member: guild.members.cache.get(author.id), guild, channel, reply: send, mentions: { members: new Collection(), users: new Collection() } };
  return { client, message, guild, channel, sent };
}

/** Emojis de player viram o arquivo do repositório: os cadastrados no Discord têm id próprio por aplicação. */
function useLocalPlayerIcons() {
  const { ICONS } = require("../handlers/playerIcons");
  Object.keys(ICONS).forEach((key, index) => { ICONS[key] = `<:player_${key}:${100000000000000000n + BigInt(index)}>`; });
}

/** Ids com hora e as opções do menu fechado não aparecem na página e mudariam a cada captura. */
const dropUnseen = (key, value) => (["custom_id", "options"].includes(key) ? undefined : value);
const toPlain = ({ embeds = [], components = [] }) => JSON.parse(JSON.stringify({ embeds: embeds.map((embed) => embed.toJSON()), components: components.map((component) => component.toJSON()) }, dropUnseen));

async function capture() {
  const UserCoins = require("../databases/kingcoin");
  const lia = createUser("100000000000000001", "lia");
  const caio = createUser("100000000000000002", "caio");
  const rafa = createUser("100000000000000003", "rafa");
  const nico = createUser("100000000000000004", "nico");

  // Uma mão que ainda pede decisão, com cartas de imagem.
  const cards = [[11, 0], [6, 1], [9, 2], [4, 3]].flatMap(([value, suit]) => [(value + 0.5) / 13, (suit + 0.5) / 4]);
  const { random } = Math;
  Math.random = () => cards.shift() ?? random();
  answer(UserCoins, "findOneAndUpdate", { userId: lia.id, coins: 5000 });
  answer(UserCoins, "findOne", { userId: lia.id, coins: 5000 });
  const jogos = createContext(lia);
  require("../commands/Cassino/blackjack").run(jogos.client, jogos.message, ["200"]);
  while (!jogos.sent.length) await new Promise((resolve) => setImmediate(resolve));
  Math.random = random;

  const wallet = { userId: caio.id, coins: 4200, lastDaily: new Date(Date.now() - 25 * 60 * 60 * 1000), stats: { dailyStreak: 6 } };
  const { getDailyReward } = require("../handlers/economyProgress");
  answer(UserCoins, "findOne", wallet);
  answer(UserCoins, "findOneAndUpdate", { ...wallet, coins: wallet.coins + getDailyReward(7) });
  const moedas = createContext(caio);
  await require("../commands/Economia/daily").run(moedas.client, moedas.message, []).catch(() => {});

  const store = require("../handlers/caseStore");
  store.createCase = async () => ({ number: 42 });
  answer(require("../databases/warnings"), "findOneAndUpdate", { warnings: [{}, {}] });
  const moderacao = createContext(rafa, [nico]);
  const warn = fs.readdirSync(path.join(__dirname, "../commands")).map((folder) => path.join(__dirname, "../commands", folder, "warn.js")).find(fs.existsSync);
  await require(warn).run(moderacao.client, moderacao.message, [nico.id, "Spam", "no", "chat"]);

  useLocalPlayerIcons();
  const { createPlayerMessage } = require("../handlers/playerMessage");
  const song = (name, artist, formattedDuration, id) => ({ name, artist, formattedDuration, url: `https://www.youtube.com/watch?v=${id}`, user: createUser("100000000000000005", "ana") });
  const musica = createPlayerMessage({
    queue: {
      id: "100000000000000000", volume: 50, repeatMode: 0, autoplay: true, previousSongs: [{}], filters: { names: [] },
      songs: [song("Monkeys Spinning Monkeys", "Kevin MacLeod", "2:11", "LrM_Y39Gmhk"), song("Sneaky Snitch", "Kevin MacLeod", "2:17", "Cm0qaXi9THA"), song("Fluffing a Duck", "Kevin MacLeod", "1:11", "XhCARou6mRI"), song("Local Forecast", "Kevin MacLeod", "3:12", "5IyL1l34PIs")],
    },
    endAt: 0, disc: Buffer.alloc(1), dashboardUrl: "https://kingbot.shardweb.app",
  });

  const tickets = createContext(rafa);
  tickets.client.ticketHandler = { createPanel: async () => {} };
  await require("../handlers/basicTicketPanel").publishBasicPanel(tickets.client, tickets.guild, tickets.channel);

  return {
    jogos: toPlain(jogos.sent[0]), moedas: toPlain(moedas.sent[0]), musica: toPlain(musica),
    moderacao: toPlain(moderacao.sent.at(-1)), tickets: toPlain(tickets.sent[0]),
  };
}

capture().then((demos) => {
  fs.writeFileSync(path.join(__dirname, "../dashboard/homeDemos.json"), `${JSON.stringify(demos, null, 2)}\n`);
  console.log("Mensagens salvas:", Object.keys(demos).join(", "));
  process.exit();
}).catch((error) => {
  console.error(error);
  process.exit(1);
});
