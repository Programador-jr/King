const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const http = require("node:http");
const express = require("express");
const { afterEach, beforeEach, test } = require("node:test");
const { createTopggWebhook } = require("../dashboard/topggWebhook");
const VoteReward = require("../databases/voteReward");
const UserCoins = require("../databases/kingcoin");
const { handleVote, BASE_REWARD } = require("../handlers/voteReward");

const SECRET = "whs_test-only";
const USER_ID = "160105994217586689";
const BOT_ID = "816415065405915146";
const silent = { log() {}, error() {} };

const voteCreate = ({ id = "808499215864008704", weight = 1, userId = USER_ID } = {}) => ({
  type: "vote.create",
  data: {
    id,
    weight,
    created_at: "2026-02-09T00:47:14.251Z",
    expires_at: "2026-02-09T12:47:14.251Z",
    project: { id: "1", type: "bot", platform: "discord", platform_id: BOT_ID },
    query: {},
    user: { id: "2", platform_id: userId, name: "tester", avatar_url: "" },
  },
});

const sign = (body, { secret = SECRET, time = Math.floor(Date.now() / 1000) } = {}) => (
  `t=${time},v1=${crypto.createHmac("sha256", secret).update(`${time}.${body}`).digest("hex")}`
);

let server;
let url;
let saved;
let notified;
let saveVote;

beforeEach(async () => {
  saved = [];
  notified = [];
  saveVote = async (vote) => { saved.push(vote); return { success: true, userId: vote.userId }; };
  const app = express();
  app.post("/", express.raw({ type: () => true }), createTopggWebhook({
    secret: SECRET,
    saveVote: (vote) => saveVote(vote),
    afterVote: async (result) => { notified.push(result); throw new Error("DM fechada"); },
    logger: silent,
  }));
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${server.address().port}/`;
});

afterEach(() => new Promise((resolve) => {
  server.close(resolve);
  server.closeAllConnections();
}));

const send = (body, headers) => fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body });

test("recusa assinatura ausente, malformada, errada, vencida ou de outro corpo", async () => {
  const body = JSON.stringify(voteCreate());
  const now = Math.floor(Date.now() / 1000);
  const rejected = [
    {},
    { "x-topgg-signature": "lixo" },
    { "x-topgg-signature": `t=${now},v1=abc` },
    { "x-topgg-signature": `t=${now}` },
    { "x-topgg-signature": sign(body, { secret: "outro" }) },
    { "x-topgg-signature": sign(body, { time: now - 301 }) },
    { "x-topgg-signature": sign("{}") },
    { authorization: "outro" },
    // Uma assinatura invalida nao pode ser contornada com o cabecalho legado.
    { "x-topgg-signature": "lixo", authorization: SECRET },
  ];
  for (const headers of rejected) {
    assert.equal((await send(body, headers)).status, 401, JSON.stringify(headers));
  }
  assert.equal(saved.length, 0);
});

test("aceita um voto v1 assinado e responde mesmo se o aviso falhar", async () => {
  const body = JSON.stringify(voteCreate({ weight: 2 }));
  assert.equal((await send(body, { "x-topgg-signature": sign(body) })).status, 204);
  assert.deepEqual(saved, [{
    type: "vote",
    voteId: "808499215864008704",
    userId: USER_ID,
    botId: BOT_ID,
    isWeekend: true,
    votedAt: new Date("2026-02-09T00:47:14.251Z"),
  }]);
  assert.equal(notified.length, 1);
});

test("aceita um voto v0 com o segredo em Authorization", async () => {
  const body = JSON.stringify({ bot: BOT_ID, user: USER_ID, type: "upvote", isWeekend: false });
  assert.equal((await send(body, { authorization: SECRET })).status, 204);
  assert.equal(saved[0].userId, USER_ID);
  assert.equal(saved[0].voteId, null);
});

test("testes e eventos desconhecidos nao geram recompensa", async () => {
  for (const type of ["webhook.test", "test", "integration.delete"]) {
    const body = JSON.stringify({ type, data: {} });
    assert.equal((await send(body, { "x-topgg-signature": sign(body) })).status, 204);
  }
  assert.equal(saved.length, 0);
});

test("corpo invalido recebe 400 e falha no banco recebe 500 para o Top.gg reenviar", async () => {
  for (const body of ["{", JSON.stringify(voteCreate({ userId: "" }))]) {
    assert.equal((await send(body, { "x-topgg-signature": sign(body) })).status, 400);
  }
  saveVote = async () => { throw new Error("banco fora do ar"); };
  const body = JSON.stringify(voteCreate());
  assert.equal((await send(body, { "x-topgg-signature": sign(body) })).status, 500);
  assert.equal(notified.length, 0);
});

function stubDatabase(t) {
  const votes = [];
  const wallet = { coins: 0 };
  const find = (filter) => {
    const match = votes.findLast((vote) => (filter.voteId ? vote.voteId === filter.voteId : vote.userId === filter.userId)) || null;
    return { sort: async () => match, then: (resolve, reject) => Promise.resolve(match).then(resolve, reject) };
  };
  t.mock.method(console, "log", () => {});
  t.mock.method(VoteReward, "findOne", find);
  t.mock.method(VoteReward, "create", async (vote) => {
    if (vote.voteId && votes.some((item) => item.voteId === vote.voteId)) throw Object.assign(new Error("E11000"), { code: 11000 });
    const record = { ...vote, _id: votes.length + 1 };
    votes.push(record);
    return record;
  });
  t.mock.method(VoteReward, "deleteOne", async ({ _id }) => { votes.splice(votes.findIndex((vote) => vote._id === _id), 1); });
  t.mock.method(UserCoins, "updateOne", async (_filter, update) => {
    if (wallet.fail) throw new Error("banco fora do ar");
    wallet.coins += update.$inc.coins;
  });
  return { votes, wallet };
}

test("um voto reenviado, mesmo em paralelo, paga uma vez so", async (t) => {
  const { wallet } = stubDatabase(t);
  const vote = { voteId: "1", userId: USER_ID, botId: BOT_ID, isWeekend: true };
  const results = await Promise.all([handleVote(vote), handleVote(vote)]);
  assert.deepEqual(results.map((result) => result.success).sort(), [false, true]);
  assert.equal((await handleVote(vote)).reason, "duplicate");
  assert.equal(wallet.coins, BASE_REWARD * 2);
});

test("na v0, sem ID, o intervalo de 12h evita pagar o reenvio", async (t) => {
  const { wallet } = stubDatabase(t);
  assert.equal((await handleVote({ userId: USER_ID })).success, true);
  assert.equal((await handleVote({ userId: USER_ID })).reason, "cooldown");
  assert.equal(wallet.coins, BASE_REWARD);
});

test("se as moedas falharem, o reenvio do mesmo voto ainda recompensa", async (t) => {
  const { votes, wallet } = stubDatabase(t);
  wallet.fail = true;
  await assert.rejects(handleVote({ voteId: "1", userId: USER_ID }));
  assert.equal(votes.length, 0);
  wallet.fail = false;
  assert.equal((await handleVote({ voteId: "1", userId: USER_ID })).success, true);
  assert.equal(wallet.coins, BASE_REWARD);
});

test("um webhook recusado deixa um aviso no log, sem expor o segredo", async () => {
  const errors = [];
  const handler = createTopggWebhook({ secret: SECRET, saveVote: async () => {}, logger: { log() {}, error: (line) => errors.push(line) } });
  const request = (headers) => ({ body: Buffer.from("{}"), get: (name) => headers[name] });
  const response = { status(code) { this.code = code; return this; }, json() {} };

  await handler(request({ "x-topgg-signature": "t=1,v1=abc" }), response);
  assert.equal(response.code, 401);
  await handler(request({ authorization: "outro" }), response);
  await handler(request({}), response);

  assert.equal(errors.length, 3);
  assert.match(errors[0], /assinatura v1/);
  assert.match(errors[1], /Authorization v0/);
  assert.match(errors[2], /sem credencial/);
  assert.ok(errors.every((line) => !line.includes(SECRET) && !line.includes("outro")));
});
