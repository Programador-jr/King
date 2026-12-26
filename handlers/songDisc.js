/** Disco de vinil com a capa da música no centro, igual ao do player do site. */
const { createCanvas } = require("@napi-rs/canvas");
const { drawCover, getImage } = require("./profileCard");

const SIZE = 256;
const COVER = 124;
const RING = 7;

function drawCircle(ctx, radius, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(SIZE / 2, SIZE / 2, radius, 0, Math.PI * 2);
  ctx.fill();
}

/** Devolve um PNG, ou null quando a capa não abre: aí a mensagem usa a miniatura comum. */
async function createSongDisc(coverUrl) {
  const cover = coverUrl?.startsWith("https://") ? await getImage(coverUrl) : null;
  if (!cover) return null;
  const canvas = createCanvas(SIZE, SIZE);
  const ctx = canvas.getContext("2d");
  for (let radius = SIZE / 2, dark = true; radius > COVER / 2; radius -= RING, dark = !dark) drawCircle(ctx, radius, dark ? "#0b0b0d" : "#26262b");
  ctx.beginPath();
  ctx.arc(SIZE / 2, SIZE / 2, COVER / 2, 0, Math.PI * 2);
  ctx.clip();
  drawCover(ctx, cover, (SIZE - COVER) / 2, (SIZE - COVER) / 2, COVER, COVER);
  return canvas.toBuffer("image/png");
}

module.exports = { createSongDisc };
