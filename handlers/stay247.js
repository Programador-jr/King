/** Modo 24/7: o bot continua no canal de voz com a fila vazia ou sem ouvintes. */
const { getListenerIds } = require("./skipVote");

const SETTING_KEY = "stay247";

const isStay247 = (client, guildId) => client.settings.get(guildId, SETTING_KEY) === true;

/** Sai do canal se não houver música tocando ou ninguém ouvindo. */
async function leaveIfIdle(client, guildId) {
  const player = client.lavalink?.getPlayer(guildId);
  if (!player) return false;
  const channel = client.guilds.cache.get(guildId)?.channels.cache.get(player.voiceChannelId);
  if (player.queue?.current && getListenerIds(channel).length > 0) return false;
  await client.lavalink.stop(guildId);
  return true;
}

/** Salva a opção. Ao desligar, sai do canal na hora se o bot estiver parado nele. */
async function setStay247(client, guildId, enabled) {
  const wasEnabled = isStay247(client, guildId);
  client.settings.set(guildId, Boolean(enabled), SETTING_KEY);
  client.lavalink?.emit?.("stay247", guildId);
  if (enabled || !wasEnabled) return { left: false };
  return { left: await leaveIfIdle(client, guildId) };
}

module.exports = { SETTING_KEY, isStay247, leaveIfIdle, setStay247 };
