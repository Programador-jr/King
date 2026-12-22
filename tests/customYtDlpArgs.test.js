const assert = require("node:assert/strict");
const { test } = require("node:test");

const { buildArgs, isSafeMediaUrl, CustomYtDlpPlugin } = require("../handlers/customYtDlp");

test("isSafeMediaUrl aceita apenas URLs http(s) absolutas", () => {
  assert.equal(isSafeMediaUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), true);
  assert.equal(isSafeMediaUrl("http://soundcloud.com/artist/track"), true);
  assert.equal(isSafeMediaUrl("  https://example.com/a  "), true);

  for (const bad of [
    "--exec=touch /tmp/pwned",
    "-o /tmp/x",
    "ftp://example.com/file",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "nao e url",
    "https://exa mple.com",
    "",
    null,
    undefined,
    42,
  ]) {
    assert.equal(isSafeMediaUrl(bad), false, `deveria recusar ${String(bad)}`);
  }
});

test("buildArgs coloca as flags antes e a URL depois de --", () => {
  const args = buildArgs("https://youtu.be/abc", { dumpSingleJson: true, format: "best", noWarnings: false });
  assert.deepEqual(args, ["--dump-single-json", "--format", "best", "--", "https://youtu.be/abc"]);
});

test("buildArgs recusa entradas que poderiam virar opcoes do yt-dlp", () => {
  assert.throws(() => buildArgs("--exec=id", { dumpSingleJson: true }), /invalida/i);
  assert.throws(() => buildArgs("file:///etc/passwd"), /invalida/i);
});

test("validate do plugin usa a mesma checagem", () => {
  const validate = CustomYtDlpPlugin.prototype.validate;
  assert.equal(validate("https://www.youtube.com/watch?v=x"), true);
  assert.equal(validate("--exec=id"), false);
});
