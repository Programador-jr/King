const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createAlbumTracks } = require("../handlers/albumTracks");

const item = (id, title, artists, seconds, type = "MUSIC_VIDEO_TYPE_ATV") => ({
  id, title, artists: artists.map((name) => ({ name })), duration: { seconds },
  endpoint: { payload: { watchEndpointMusicSupportedConfigs: { watchEndpointMusicConfig: { musicVideoType: type } } } },
});
const setup = (contents) => {
  const asked = [];
  const { find } = createAlbumTracks({ getClient: async () => ({ music: { search: async (...args) => { asked.push(args); return { songs: { contents } }; } } }) });
  return { asked, find };
};

test("escolhe a versão pela duração e deixa de fora clipes e outras músicas", async () => {
  const { asked, find } = setup([
    item("estudio0000", "Boate Azul", ["Bruno & Marrone"], 300), item("aovivo00000", "Boate Azul (Ao Vivo)", ["Bruno & Marrone"], 346),
    item("clipe000000", "Boate Azul", ["Bruno & Marrone"], 346, "MUSIC_VIDEO_TYPE_OMV"), item("outra000000", "Dormi na Praça", ["Bruno & Marrone"], 346),
    item("cover000000", "Boate Azul", ["Fulano"], 346), item("curto", "Boate Azul", ["Bruno & Marrone"], 346),
  ]);
  assert.deepEqual(await find({ title: "Boate Azul (Ao Vivo)", artist: "Bruno & Marrone", duration: 346 }), ["aovivo00000", "estudio0000"]);
  assert.deepEqual(asked, [["Boate Azul (Ao Vivo) Bruno & Marrone", { type: "song" }]]);
});

test("participações escritas de outro jeito não atrapalham", async () => {
  const { find } = setup([item("heyjoe00000", "Hey Joe (part. Marcelo D2)", ["O Rappa"], 266)]);
  assert.deepEqual(await find({ title: "Hey Joe (feat. Marcelo D2)", artist: "O Rappa", duration: 265 }), ["heyjoe00000"]);
});

test("título de clipe do YouTube também acha a faixa", async () => {
  const { asked, find } = setup([item("numb0000000", "Numb", ["Linkin Park"], 187)]);
  assert.deepEqual(await find({ title: "Linkin Park - Numb (Official Music Video) [4K UPGRADE]", artist: "Linkin Park" }), ["numb0000000"]);
  assert.equal(asked[0][0], "linkin park - numb Linkin Park");
  assert.deepEqual(await setup(undefined).find({ title: "Numb", artist: "Linkin Park" }), []);
});
