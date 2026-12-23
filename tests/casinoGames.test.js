const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { beforeEach, test } = require("node:test");
require("../handlers/discordCompat");
const CasinoHistory = require("../databases/casinoHistory");
const EconomyDaily = require("../databases/economyDaily");
const UserCoins = require("../databases/kingcoin");
const blackjack = require("../commands/Cassino/blackjack");
const minas = require("../commands/Cassino/minas");

const tick = () => new Promise((resolve) => setImmediate(resolve));
let changes;
let history;

UserCoins.findOneOrCreate = async () => ({ coins: 1000 });
UserCoins.findOneAndUpdate = async (_filter, { $inc }) => { await tick(); changes.push($inc.coins); };
UserCoins.updateOne = async () => ({ modifiedCount: 0 });
UserCoins.findOne = () => ({ lean: async () => null });
EconomyDaily.findOne = () => ({ lean: async () => null });
EconomyDaily.findOneAndUpdate = () => ({ lean: async () => ({ day: "2026-12-22" }) });
CasinoHistory.create = async (entry) => { history.push(entry); };

beforeEach(() => { changes = []; history = []; });

/** Mensagem falsa: cada resposta guarda seu coletor de botões. */
function createMessage(userId) {
  const user = { id: userId, tag: userId, displayAvatarURL: () => "https://example.com/a.png" };
  const replies = [];
  const reply = async (payload) => {
    const sent = {
      payload, edits: [], collectors: [],
      edit: async (next) => { sent.edits.push(next); },
      createMessageComponentCollector: () => {
        const collector = new EventEmitter();
        collector.stop = (reason) => { if (!collector.ended) { collector.ended = true; collector.emit("end", null, reason); } };
        sent.collectors.push(collector);
        return collector;
      },
    };
    replies.push(sent);
    return sent;
  };
  const click = (sent, customId) => sent.collectors[0].emit("collect", {
    user, customId, deferUpdate: async () => {}, update: async () => {}, reply: async () => {},
  });
  return { message: { author: user, guild: null, reply }, replies, click };
}

const waitFor = async (check) => {
  for (let attempt = 0; attempt < 200 && !check(); attempt += 1) await tick();
  assert.ok(check());
};

test("no blackjack, deixar o tempo acabar encerra a mão e vale a aposta", async (t) => {
  // Sorteio fixo: a pessoa fica com 12 e a banca com 20.
  const cards = [5, 5, 9, 9];
  let draw = 0;
  t.mock.method(Math, "random", () => (draw % 2 ? 0 * draw++ : (cards[Math.floor(draw++ / 2)] + 0.5) / 13));
  const { message, replies } = createMessage("bj-tempo");
  const game = blackjack.run({}, message, ["100"]);
  await waitFor(() => replies[0]?.collectors.length);
  replies[0].collectors[0].stop("time");
  await game;
  await waitFor(() => history.length);
  assert.deepEqual(changes, [-100]);
  assert.equal(history[0].outcome, "loss");
  assert.match(history[0].reason, /Tempo esgotado/);
});

test("no Minas, dois cliques em sacar pagam uma vez só", async (t) => {
  // Mina na casa 1.
  t.mock.method(Math, "random", () => 0);
  const { message, replies, click } = createMessage("minas-duplo");
  const game = minas.run({}, message, ["100", "1", "3"]);
  await waitFor(() => replies[1]?.collectors.length);
  const [board, control] = replies;
  click(board, "minas:tile:2");
  await tick();
  click(control, "minas:cashout");
  click(control, "minas:cashout");
  await game;
  await waitFor(() => history.length);
  assert.deepEqual(changes, [Math.floor(100 * minas.calculateMultiplier(1, 1, 3)) - 100]);
});
