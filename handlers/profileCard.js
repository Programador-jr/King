/** Imagens do perfil e do ranking para o Discord, com os mesmos banners e emblemas do painel. */
const path = require("node:path");
const { GlobalFonts, createCanvas, loadImage } = require("@napi-rs/canvas");
const { badgeImage } = require("./badges");
const { DEFAULT_BANNER, getAvatarSpot } = require("./banners");

const PUBLIC_DIR = path.join(__dirname, "../dashboard/public");
const FONT_DIR = path.join(__dirname, "../assets/fonts");
for (const weight of [500, 700]) {
  GlobalFonts.registerFromPath(path.join(FONT_DIR, `outfit-latin-${weight}-normal.woff2`), `Outfit${weight}`);
  GlobalFonts.registerFromPath(path.join(FONT_DIR, `outfit-latin-ext-${weight}-normal.woff2`), `OutfitExt${weight}`);
}

const CARD = { width: 1264, height: 480 };
const ROW = { width: 1000, height: 116, gap: 10 };
const HEADER_HEIGHT = 84;
const IMAGE_TIMEOUT_MS = 5000;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const COLORS = { surface: "#121a24", text: "#ffffff", muted: "#b9c6d6", accent: "#35d7e6", gold: "#e6bf62" };

const formatNumber = (value) => Number(value || 0).toLocaleString("pt-BR");
const localImages = new Map();

async function fetchImage(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS) });
  if (!response.ok || Number(response.headers.get("content-length")) > MAX_IMAGE_BYTES) throw new Error(`HTTP ${response.status}`);
  return loadImage(Buffer.from(await response.arrayBuffer()));
}

/** Uma arte do painel ou um endereço https. Devolve null se não der para abrir. */
function getImage(source) {
  if (source.startsWith("https://")) return fetchImage(source).catch(() => null);
  if (!localImages.has(source)) localImages.set(source, loadImage(path.join(PUBLIC_DIR, source)).catch(() => null));
  return localImages.get(source);
}

async function loadAssets({ avatar, wallet }) {
  const [banner, avatarImage, badge] = await Promise.all([
    getImage(wallet?.banner?.image || DEFAULT_BANNER).then((image) => image || getImage(DEFAULT_BANNER)),
    getImage(avatar),
    wallet?.badge ? getImage(badgeImage(wallet.badge)) : null,
  ]);
  return { banner, avatarImage, badge };
}

const setFont = (ctx, size, weight = 700) => { ctx.font = `${size}px Outfit${weight}, OutfitExt${weight}, sans-serif`; };

/** Diminui a letra até caber e, no tamanho mínimo, corta com reticências. */
function fitText(ctx, text, maxWidth, size, minSize, weight = 700) {
  let current = size;
  setFont(ctx, current, weight);
  while (current > minSize && ctx.measureText(text).width > maxWidth) setFont(ctx, current -= 1, weight);
  if (ctx.measureText(text).width <= maxWidth) return text;
  const letters = [...text];
  while (letters.length && ctx.measureText(`${letters.join("")}…`).width > maxWidth) letters.pop();
  return `${letters.join("").trimEnd()}…`;
}

/** Desenha a imagem cobrindo a área, sem deformar. focusY escolhe a altura que fica visível. */
function drawCover(ctx, image, x, y, width, height, focusY = 0.5) {
  if (!image) return;
  const scale = Math.max(width / image.width, height / image.height);
  const [w, h] = [image.width * scale, image.height * scale];
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, width, height);
  ctx.clip();
  ctx.drawImage(image, x + (width - w) / 2, y + (height - h) * focusY, w, h);
  ctx.restore();
}

function drawAvatar(ctx, image, centerX, centerY, size) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(centerX, centerY, size / 2, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = "#2b3646";
  ctx.fillRect(centerX - size / 2, centerY - size / 2, size, size);
  if (image) ctx.drawImage(image, centerX - size / 2, centerY - size / 2, size, size);
  ctx.restore();
}

function drawCoin(ctx, centerX, centerY, radius) {
  ctx.fillStyle = "#a8771f";
  ctx.beginPath();
  ctx.arc(centerX, centerY + radius * 0.14, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = COLORS.gold;
  ctx.beginPath();
  ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
  ctx.fill();
  const unit = radius / 24;
  ctx.fillStyle = "#6b4a10";
  ctx.beginPath();
  for (const [x, y] of [[-14, 11], [-16, -9], [-7, -1], [0, -13], [7, -1], [16, -9], [14, 11]]) ctx.lineTo(centerX + x * unit, centerY + y * unit);
  ctx.fill();
}

/** Nome, emblema e título, com o bloco centralizado na altura. */
function drawIdentity(ctx, { name, wallet, badge }, { x, centerY, width, size, minSize }) {
  const badgeSize = badge ? size * 1.25 : 0;
  const text = fitText(ctx, name, width - (badge ? badgeSize + 10 : 0), size, minSize);
  const title = wallet?.title?.name;
  const nameY = centerY + (title ? -size * 0.05 : size * 0.35);
  ctx.fillStyle = COLORS.text;
  ctx.fillText(text, x, nameY);
  const middle = nameY - ctx.measureText("H").actualBoundingBoxAscent / 2;
  if (badge) ctx.drawImage(badge, x + ctx.measureText(text).width + 10, middle - badgeSize / 2, badgeSize, badgeSize);
  if (!title) return;
  const titleSize = Math.round(size * 0.66);
  ctx.fillStyle = "#d9e6f2";
  ctx.fillText(fitText(ctx, title, width, titleSize, 16, 500), x, nameY + size * 0.95);
}

function drawPlate(ctx, text, label, centerX, centerY, maxWidth, drawIcon) {
  const [size, labelSize, icon] = [30, 21, 44];
  setFont(ctx, labelSize, 500);
  const labelWidth = ctx.measureText(label).width;
  const value = fitText(ctx, text, maxWidth - icon - labelWidth - 10, size, 18);
  const valueWidth = ctx.measureText(value).width;
  const start = centerX - (icon + valueWidth + 10 + labelWidth) / 2;
  ctx.fillStyle = COLORS.text;
  ctx.fillText(value, start + icon, centerY + size * 0.35);
  setFont(ctx, labelSize, 500);
  ctx.fillText(label, start + icon + valueWidth + 10, centerY + size * 0.35);
  drawIcon(start + 16, centerY);
}

const setShadow = (ctx, on = true) => { ctx.shadowColor = on ? "rgba(0, 0, 0, 0.9)" : "transparent"; ctx.shadowBlur = on ? 8 : 0; };

/** Cartão do perfil, como no topo da página do painel. */
async function renderProfileCard({ name, avatar, wallet, position }) {
  const image = wallet?.banner?.image;
  const [assets, trophy] = await Promise.all([loadAssets({ avatar, wallet }), getImage("/badges/trophy.png")]);
  // Se a arte da moldura não abrir, o cartão comum é usado.
  const spot = assets.banner ? getAvatarSpot(image) : null;
  const canvas = createCanvas(CARD.width, CARD.height);
  const ctx = canvas.getContext("2d");
  const person = { name, wallet, badge: assets.badge };
  const coins = formatNumber(wallet?.coins);
  const place = position ? `${formatNumber(position)}º` : "Sem posição";
  const drawTrophy = (x, y) => trophy && ctx.drawImage(trophy, x - 19, y - 19, 38, 38);
  const drawCoins = (x, y) => drawCoin(ctx, x, y, 16);

  ctx.fillStyle = COLORS.surface;
  ctx.fillRect(0, 0, CARD.width, CARD.height);
  if (spot) {
    drawCover(ctx, assets.banner, 0, 0, CARD.width, CARD.height);
    drawAvatar(ctx, assets.avatarImage, spot.x, spot.y, spot.size);
    const shade = ctx.createRadialGradient(0, 0, 0, 0, 0, 180);
    shade.addColorStop(0, "rgba(0, 0, 0, 0.55)");
    shade.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.save();
    ctx.translate(665, 285);
    ctx.scale(1, 0.42);
    ctx.fillStyle = shade;
    ctx.fillRect(-180, -180, 360, 360);
    ctx.restore();
    setShadow(ctx);
    drawIdentity(ctx, person, { x: 486, centerY: 285, width: 358, size: 40, minSize: 24 });
    drawPlate(ctx, coins, "King Coins", 1038, 246, 320, drawCoins);
    drawPlate(ctx, place, position ? "no ranking" : "", 1038, 322, 320, drawTrophy);
  } else {
    drawCover(ctx, assets.banner, 0, 0, CARD.width, 316);
    ctx.fillStyle = COLORS.surface;
    ctx.beginPath();
    ctx.arc(170, 324, 112, 0, Math.PI * 2);
    ctx.fill();
    drawAvatar(ctx, assets.avatarImage, 170, 324, 204);
    drawIdentity(ctx, person, { x: 310, centerY: 396, width: 520, size: 52, minSize: 28 });
    drawPlate(ctx, coins, "King Coins", 1040, 370, 380, drawCoins);
    drawPlate(ctx, place, position ? "no ranking" : "", 1040, 430, 380, drawTrophy);
  }
  return canvas.encode("webp", 90);
}

function drawRow(ctx, row, assets, y) {
  const { width, height } = ROW;
  const isEpic = Boolean(getAvatarSpot(row.wallet?.banner?.image));
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(0, y, width, height, 16);
  ctx.clip();
  ctx.fillStyle = COLORS.surface;
  ctx.fillRect(0, y, width, height);
  // Nas molduras, a faixa de cima é a que tem arte sem o painel vazio.
  drawCover(ctx, assets.banner, 0, y, width, height, isEpic ? 0.12 : 0.5);
  const shade = ctx.createLinearGradient(0, 0, width, 0);
  for (const [stop, alpha] of [[0, 0.82], [0.42, 0.62], [0.68, 0.2], [1, 0.72]]) shade.addColorStop(stop, `rgba(8, 12, 18, ${alpha})`);
  ctx.fillStyle = shade;
  ctx.fillRect(0, y, width, height);
  ctx.restore();
  if (row.isMe) {
    ctx.strokeStyle = COLORS.accent;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(2, y + 2, width - 4, height - 4, 15);
    ctx.stroke();
  }

  const centerY = y + height / 2;
  setShadow(ctx);
  ctx.fillStyle = [COLORS.gold, "#d5dee9", "#dc9a63"][row.position - 1] || COLORS.text;
  ctx.textAlign = "center";
  const place = fitText(ctx, formatNumber(row.position), 74, 44, 20);
  ctx.fillText(place, 50, centerY + 15);
  ctx.textAlign = "left";
  drawAvatar(ctx, assets.avatarImage, 142, centerY, 84);
  drawIdentity(ctx, { name: row.name, wallet: row.wallet, badge: assets.badge }, { x: 204, centerY, width: 510, size: 38, minSize: 24 });
  const coins = fitText(ctx, formatNumber(row.wallet.coins), 210, 38, 20);
  const coinsWidth = ctx.measureText(coins).width;
  ctx.fillStyle = COLORS.text;
  ctx.fillText(coins, width - 28 - coinsWidth, centerY + 13);
  setShadow(ctx, false);
  drawCoin(ctx, width - 28 - coinsWidth - 30, centerY, 18);
}

/** Ranking em faixas. Cada linha é { name, avatar, wallet, position, isMe }. */
async function renderRanking({ title, subtitle, rows }) {
  const canvas = createCanvas(ROW.width, HEADER_HEIGHT + rows.length * (ROW.height + ROW.gap) - ROW.gap);
  const ctx = canvas.getContext("2d");
  const assets = await Promise.all(rows.map(loadAssets));
  ctx.fillStyle = "#0b1017";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  setFont(ctx, 26, 500);
  const subtitleWidth = ctx.measureText(subtitle).width;
  ctx.fillStyle = COLORS.muted;
  ctx.fillText(subtitle, ROW.width - 28 - subtitleWidth, 45);
  ctx.fillStyle = COLORS.text;
  ctx.fillText(fitText(ctx, title, ROW.width - subtitleWidth - 90, 36, 22), 28, 48);
  rows.forEach((row, index) => drawRow(ctx, row, assets[index], HEADER_HEIGHT + index * (ROW.height + ROW.gap)));
  return canvas.encode("webp", 88);
}

module.exports = { renderProfileCard, renderRanking };
