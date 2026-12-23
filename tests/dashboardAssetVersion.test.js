const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const ejs = require("ejs");
const { test } = require("node:test");
const createAssetUrl = require("../dashboard/assetVersion");

const viewsDir = path.join(__dirname, "../dashboard/views");
const publicDir = path.join(__dirname, "../dashboard/public");
const views = fs.readdirSync(viewsDir, { recursive: true }).filter((file) => file.endsWith(".ejs"));

test("asset muda o endereco quando o conteudo do arquivo muda", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "king-assets-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "style.css");
  const asset = createAssetUrl(dir);

  fs.writeFileSync(file, "a{}");
  const first = asset("/style.css");
  assert.match(first, /^\/style\.css\?v=[0-9a-f]{10}$/);
  assert.equal(asset("/style.css"), first);

  fs.writeFileSync(file, "a{color:red}");
  assert.notEqual(asset("/style.css"), first);
  assert.equal(asset("/nao-existe.css"), "/nao-existe.css");
});

test("as views usam asset() em todo CSS e JS local, com arquivos que existem", () => {
  for (const view of views) {
    const source = fs.readFileSync(path.join(viewsDir, view), "utf8");
    assert.doesNotMatch(source, /(?:href|src)=["']\/[^"'/][^"']*\.(?:css|js)["'?]/, `${view} aponta um arquivo sem versao`);
    for (const [, url] of source.matchAll(/asset\('([^']+)'\)/g)) {
      assert.ok(fs.existsSync(path.join(publicDir, url)), `${view}: ${url} nao existe`);
    }
    assert.doesNotThrow(() => ejs.compile(source, { filename: path.join(viewsDir, view) }), view);
  }
});
