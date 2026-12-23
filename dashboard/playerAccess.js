/** Quem pode controlar o player pelo painel: as mesmas regras dos comandos no Discord. */
const { check_if_dj } = require("../handlers/functions");

const MESSAGES = {
  login: "Faça login no dashboard para controlar o player.",
  "not-member": "Você não faz parte deste servidor.",
  voice: "Entre no canal de voz em que o bot está para controlar o player.",
  vote: "Você não é DJ neste servidor, então pode votar para pular a música.",
  full: "",
};

/** Nível de acesso: "login" | "not-member" | "voice" | "vote" | "full". */
function getAccessLevel({ client, userId, member, queue }) {
  if (!userId) return "login";
  if (!member) return "not-member";
  const botChannelId = queue?.voiceChannel?.id;
  if (!botChannelId || member.voice?.channelId !== botChannelId) return "voice";
  return check_if_dj(client, member, queue.songs[0]) ? "vote" : "full";
}

const canRunAction = (level, action) => level === "full" || (level === "vote" && action === "skip");

async function fetchMember(guild, userId) {
  if (!guild || !userId) return null;
  return guild.members.cache.get(userId) || guild.members.fetch(userId).catch(() => null);
}

module.exports = { MESSAGES, canRunAction, fetchMember, getAccessLevel };
