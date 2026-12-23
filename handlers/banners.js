/**
 * Os banners épicos são molduras de 1264 x 480 com um círculo para a foto, um painel para o nome e duas placas.
 * Só o círculo muda entre as artes: centro e diâmetro, em pixels da imagem.
 */
const EPIC_BANNER = /^\/banners\/epico-/;
const DEFAULT_BANNER = "/banners/padrao.svg";
const AVATAR_SPOT = { x: 236, y: 244, size: 250 };
const AVATAR_SPOTS = {
  "/banners/epico-ametista.webp": { x: 237, y: 250, size: 250 },
  "/banners/epico-cibernetico.webp": { x: 240, y: 256, size: 318 },
};
const isEpicBanner = (image) => EPIC_BANNER.test(image || "");
const getAvatarSpot = (image) => (isEpicBanner(image) ? AVATAR_SPOTS[image] || AVATAR_SPOT : null);

module.exports = { DEFAULT_BANNER, getAvatarSpot, isEpicBanner };
