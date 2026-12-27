/** Cor que domina a capa de uma música, usada para tingir o player do site. */
const { createCanvas } = require("@napi-rs/canvas");
const { drawCover, getImage } = require("./profileCard");

const SIZE = 24;
const SECTORS = 18;
const MIN_STRENGTH = 0.04;
const MAX_CACHED = 200;
const cache = new Map();

/** Devolve { hue, saturation }, ou null para capas em preto e branco. */
function findColor(pixels) {
  const sectors = Array.from({ length: SECTORS }, () => ({ weight: 0, hue: 0, saturation: 0 }));
  for (let i = 0; i < pixels.length; i += 4) {
    const [red, green, blue] = [pixels[i], pixels[i + 1], pixels[i + 2]].map((value) => value / 255);
    const max = Math.max(red, green, blue);
    const range = max - Math.min(red, green, blue);
    if (!range) continue;
    const sector = max === red ? (green - blue) / range : max === green ? 2 + (blue - red) / range : 4 + (red - green) / range;
    const hue = (sector * 60 + 360) % 360;
    const saturation = range / (1 - Math.abs(2 * max - range - 1));
    // range já é baixo nos tons quase pretos, brancos ou cinza, que não definem a cor da capa.
    const group = sectors[Math.floor(hue / (360 / SECTORS)) % SECTORS];
    group.weight += range;
    group.hue += hue * range;
    group.saturation += Math.min(1, saturation) * range;
  }
  const strongest = sectors.reduce((best, sector) => (sector.weight > best.weight ? sector : best));
  if (strongest.weight / (pixels.length / 4) < MIN_STRENGTH) return null;
  return { hue: Math.round(strongest.hue / strongest.weight), saturation: Number((strongest.saturation / strongest.weight).toFixed(2)) };
}

async function getCoverColor(url) {
  if (!url?.startsWith("https://")) return null;
  if (cache.has(url)) return cache.get(url);
  const image = await getImage(url);
  if (!image) return null;
  const ctx = createCanvas(SIZE, SIZE).getContext("2d");
  drawCover(ctx, image, 0, 0, SIZE, SIZE);
  const color = findColor(ctx.getImageData(0, 0, SIZE, SIZE).data);
  cache.set(url, color);
  if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value);
  return color;
}

module.exports = { findColor, getCoverColor };
