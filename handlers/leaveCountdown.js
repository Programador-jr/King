/** Aviso com contagem regressiva antes de o King sair do canal de voz. */
const { MessageEmbed } = require("discord.js");
const ee = require("../botconfig/embed.json");
const { ICONS } = require("./playerIcons");
const { getListenerIds } = require("./skipVote");
const { isStay247, leaveIfIdle } = require("./stay247");

const LEAVE_AFTER_MS = 60 * 1000;
/** Alguém pediu uma música e a busca ainda não terminou. */
const RETRY_MS = 5 * 1000;

const REASONS = {
  finished: { now: "A fila acabou", past: "A fila acabou e ninguém pediu outra música.", stay: "Peça outra música com `/play` para eu continuar." },
  alone: { now: "Fiquei sozinho no canal", past: "Fiquei sozinho no canal.", stay: "Se alguém voltar, eu continuo." },
};

/** Contagem de cada servidor. */
const countdowns = new Map();

const schedule = (client, guildId, delay) => {
  const timer = setTimeout(() => finishCountdown(client, guildId), delay);
  timer.unref?.();
  return timer;
};

const createEmbed = (title, description, color) => new MessageEmbed().setColor(color).setTitle(title).setDescription(description).setFooter(ee.footertext, ee.footericon);

/** O Discord atualiza o tempo sozinho na tela de cada pessoa, sem editar a mensagem. */
const createCountdownMessage = (reason, leavesAt) => ({
  embeds: [createEmbed(REASONS[reason].now, `${ICONS.stop} **Vou sair do canal <t:${Math.floor(leavesAt / 1000)}:R>.**\n${REASONS[reason].stay}`, ee.color)],
});

function shouldStay(client, guildId) {
  if (isStay247(client, guildId)) return true;
  const player = client.lavalink.getPlayer(guildId);
  const channel = client.guilds.cache.get(guildId)?.channels.cache.get(player?.voiceChannelId);
  return Boolean(player?.queue?.current) && getListenerIds(channel).length > 0;
}

/** Tira a contagem e devolve a mensagem, se já foi enviada. */
async function clear(guildId) {
  const countdown = countdowns.get(guildId);
  if (!countdown) return null;
  countdowns.delete(guildId);
  clearTimeout(countdown.timer);
  return (await countdown.message) || null;
}

async function cancelLeave(guildId) {
  const message = await clear(guildId);
  await message?.delete?.().catch(() => {});
}

/** Cancela se o motivo de sair acabou: voltou a tocar com alguém ouvindo, ou o 24/7 foi ligado. */
async function cancelIfStaying(client, guildId) {
  if (countdowns.has(guildId) && shouldStay(client, guildId)) await cancelLeave(guildId);
}

async function finishCountdown(client, guildId) {
  const countdown = countdowns.get(guildId);
  if (!countdown) return;
  if (client.lavalink.pendingPlays?.get(guildId)) {
    countdown.timer = schedule(client, guildId, RETRY_MS);
    return;
  }
  if (shouldStay(client, guildId)) return void await cancelLeave(guildId);
  const { reason } = countdown;
  // Sai da lista antes de sair do canal, para o encerramento do player não apagar o aviso.
  const message = await clear(guildId);
  try {
    await leaveIfIdle(client, guildId);
    await message?.edit?.({ embeds: [createEmbed("Saí do canal", REASONS[reason].past, ee.wrongcolor)] });
  } catch (error) {
    console.error("[Saída] Falha ao sair do canal:", error?.message || error);
  }
}

/** Uma contagem por servidor: se já houver uma, ela continua valendo. */
function startLeave(client, guildId, reason) {
  if (countdowns.has(guildId) || isStay247(client, guildId)) return false;
  const player = client.lavalink.getPlayer(guildId);
  if (!player) return false;
  const channel = client.channels.cache.get(player.textChannelId);
  const message = Promise.resolve(channel?.send(createCountdownMessage(reason, Date.now() + LEAVE_AFTER_MS))).catch(() => null);
  countdowns.set(guildId, { reason, message, timer: schedule(client, guildId, LEAVE_AFTER_MS) });
  return true;
}

module.exports = { LEAVE_AFTER_MS, cancelIfStaying, cancelLeave, createCountdownMessage, startLeave };
