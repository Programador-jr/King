const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

/**
 * Devolve a funcao que as views usam para apontar CSS e JS: asset("/style.css") vira
 * "/style.css?v=<hash do conteudo>". Quando o arquivo muda, o endereco muda junto e o
 * navegador (e o Cloudflare) baixam a versao nova em vez de usar a do cache.
 */
module.exports = function createAssetUrl(publicDirectory) {
  const versions = new Map();

  return function asset(url) {
    try {
      const file = path.join(publicDirectory, url);
      const { mtimeMs, size } = fs.statSync(file);
      const known = versions.get(url);
      // So le o arquivo de novo se ele mudou, inclusive em um deploy sem reinicio.
      if (known?.mtimeMs === mtimeMs && known.size === size) return known.url;

      const hash = crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex").slice(0, 10);
      const versioned = `${url}?v=${hash}`;
      versions.set(url, { mtimeMs, size, url: versioned });
      return versioned;
    } catch {
      // Um arquivo ausente nao pode derrubar a pagina inteira.
      return url;
    }
  };
};
