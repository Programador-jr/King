/** King Coins por minuto ouvindo música com o King. O limite diário fica em botconfig/economy.json. */
const { recordMusicMinutes } = require("./economyProgress");

const MINUTE_MS = 60_000;
/** Os minutos são gravados em blocos, para não ir ao banco a cada minuto por pessoa. */
const MINUTES_PER_SAVE = 5;

/** Quem está ouvindo agora: fora robôs, quem ensurdeceu o próprio áudio e o canal de ausentes. */
function listListeners(client) {
  const players = client.lavalink?.manager?.players;
  const listeners = new Set();
  for (const player of players?.values?.() || []) {
    if (!player.playing || player.paused || !player.queue?.current) continue;
    const guild = client.guilds.cache.get(player.guildId);
    const channel = guild?.channels.cache.get(player.voiceChannelId);
    if (!channel?.members || channel.id === guild.afkChannelId) continue;
    for (const member of channel.members.values()) {
      if (!member.user.bot && !member.voice?.selfDeaf && !member.voice?.serverDeaf) listeners.add(member.id);
    }
  }
  return listeners;
}

function startMusicRewards(client) {
  const pending = new Map();
  let ticks = 0;
  const tick = async () => {
    for (const userId of listListeners(client)) pending.set(userId, (pending.get(userId) || 0) + 1);
    ticks += 1;
    if (ticks % MINUTES_PER_SAVE) return;
    const batch = [...pending];
    pending.clear();
    for (const [userId, minutes] of batch) await recordMusicMinutes(userId, minutes);
  };
  const timer = setInterval(() => tick().catch((error) => console.error("[Música] Falha ao pagar os minutos:", error?.message || error)), MINUTE_MS);
  timer.unref?.();
  return timer;
}

module.exports = { listListeners, startMusicRewards };
