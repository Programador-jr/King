const test = require("node:test");
const assert = require("node:assert/strict");
const axios = require("axios");
const { getLyricsWithFallback, parseSyncedLyrics } = require("../handlers/lyricsService");

const entry = (duration, syncedLyrics) => ({ trackName: "Canção", artistName: "Banda", duration, plainLyrics: "um\ndois", syncedLyrics });

test("lê os tempos da letra, com linhas repetidas e pausas", () => {
  assert.deepEqual(parseSyncedLyrics("[ar:Banda]\n[00:10.50] um\n[00:20.00][01:05.25]refrão\n[00:30.00]"), [
    { time: 10.5, text: "um" }, { time: 20, text: "refrão" }, { time: 30, text: "" }, { time: 65.25, text: "refrão" },
  ]);
  assert.deepEqual(parseSyncedLyrics(null), []);
});

test("a letra só acompanha a música quando a gravação tem a mesma duração", async (t) => {
  let results = [];
  t.mock.method(axios, "get", async (url) => (url.endsWith("/get")
    ? { status: 200, data: entry(200, "[00:01.00]um") }
    : { status: 200, data: results }));

  const same = await getLyricsWithFallback({ artist: "Banda", title: "Canção", duration: 201 });
  assert.deepEqual(same.lines, [{ time: 1, text: "um" }]);

  const other = await getLyricsWithFallback({ artist: "Banda", title: "Canção", duration: 260 });
  assert.deepEqual(other.lines, []);
  assert.equal(other.lyrics, "um\ndois");

  results = [entry(200, "[00:01.00]um"), entry(301, "[00:09.00]um")];
  const longer = await getLyricsWithFallback({ artist: "Banda", title: "Canção", duration: 300 });
  assert.deepEqual(longer.lines, [{ time: 9, text: "um" }]);
});
