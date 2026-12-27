/**
 * Votação para pular a música.
 *
 * Quem é DJ, administrador, pediu a música ou está sozinho com o bot pula direto. Os demais votam, e a
 * música é pulada quando a maioria dos ouvintes do canal concorda.
 */
const ee = require("../botconfig/embed.json");
const { check_if_dj } = require("./functions");

const sessions = new Map();

/** Mais da metade dos ouvintes: 1 de 1, 2 de 2, 2 de 3, 3 de 4. */
const votesNeeded = (listeners) => Math.floor(Math.max(0, listeners) / 2) + 1;

/**
 * Registra um voto. A votação vale só para a faixa atual, e votos de quem já
 * saiu do canal deixam de contar.
 */
function registerVote({ guildId, trackKey, userId, listenerIds }) {
  const listeners = new Set(listenerIds);
  let session = sessions.get(guildId);
  if (!session || session.trackKey !== trackKey) {
    session = { trackKey, voters: new Set() };
    sessions.set(guildId, session);
  }

  const repeated = session.voters.has(userId);
  session.voters.add(userId);

  const votes = [...session.voters].filter((id) => listeners.has(id)).length;
  const needed = votesNeeded(listeners.size);
  const passed = votes >= needed;
  if (passed) sessions.delete(guildId);
  return { passed, repeated, votes, needed };
}

const clearVotes = (guildId) => sessions.delete(guildId);

/** Ouvintes humanos do canal de voz em que o bot está. */
const getListenerIds = (voiceChannel) =>
  [...(voiceChannel?.members?.values?.() || [])].filter((member) => !member.user?.bot).map((member) => member.id);

/**
 * Decide se o pedido de pular vale agora.
 * status: "no-next" | "other-channel" | "allowed" | "passed" | "voted" | "repeated"
 */
function requestSkip({ client, member, queue }) {
  if (!queue?.songs || queue.songs.length === 0) return { status: "no-next" };

  const song = queue.songs[0];
  if (!check_if_dj(client, member, song)) {
    clearVotes(queue.id);
    return { status: "allowed" };
  }

  const botChannel = member.guild.channels.cache.get(queue.voiceChannel?.id);
  const listenerIds = getListenerIds(botChannel);
  if (!listenerIds.includes(member.id)) return { status: "other-channel" };

  // O horário de início separa duas execuções seguidas da mesma faixa.
  const startedAt = client.lavalink?.lastTrackStartAt?.get(queue.id) || 0;
  const result = registerVote({
    guildId: queue.id,
    trackKey: `${song.id || song.url || song.name}:${startedAt}`,
    userId: member.id,
    listenerIds,
  });
  if (result.passed) return { status: "passed", ...result };
  return { status: result.repeated ? "repeated" : "voted", ...result };
}

const ANNOUNCE_MS = 20 * 1000;

/** Avisa no canal do painel que há uma votação, venha o voto do Discord ou do site. */
async function announceVote({ channel, member, votes, needed }) {
  const sent = await channel?.send?.({ embeds: [{
    color: Number.parseInt(ee.color.slice(1), 16),
    title: `Votação para pular: ${votes}/${needed}`,
    description: "Quem estiver ouvindo pode votar no botão de pular ou com o comando skip.",
    footer: { text: `Voto de: ${member.user.tag || member.user.username}`, icon_url: member.user.displayAvatarURL?.({ dynamic: true }) },
  }] }).catch(() => null);
  if (sent?.delete) setTimeout(() => sent.delete().catch(() => {}), ANNOUNCE_MS).unref?.();
}

module.exports = { announceVote, clearVotes, getListenerIds, registerVote, requestSkip, votesNeeded };
