/** Canal de texto do painel da música quando ela começa pelo site, onde não há uma conversa em andamento. */
const VOICE_TYPES = new Set([2, 13]);
const TEXT_TYPE = 0;
const NEEDED = ["ViewChannel", "SendMessages", "EmbedLinks"];
const MUSIC_NAME = /m[uú]sic|player|bot|comando|command|king/i;
const CHAT_NAME = /geral|general|chat|conversa|papo/i;
/** Canais em que um painel atrapalha. */
const QUIET_NAME = /regra|rule|aviso|an[uú]ncio|announce|boas.?vindas|welcome|\blogs?\b|ticket|atualiza|update/i;

const isVoice = (channel) => VOICE_TYPES.has(channel?.type);

/** O King consegue escrever, e quem está ouvindo consegue ver. */
function isUsable(channel, guild, voiceChannel) {
  if (!channel?.send || !channel.permissionsFor?.(guild.members.me)?.has(NEEDED)) return false;
  const listeners = [...(voiceChannel?.members?.values?.() || [])].filter((member) => !member.user?.bot);
  return listeners.every((member) => channel.permissionsFor(member)?.has("ViewChannel"));
}

/**
 * Ordem: canais do bot configurados no painel, o último canal em que pediram música, um canal com nome de
 * música ou comandos, o canal de conversa e, por fim, o chat do próprio canal de voz.
 */
function pickPanelChannel({ client, guild, voiceChannel }) {
  const read = (key) => client.settings?.get?.(guild.id, key);
  const byId = (id) => guild.channels?.cache?.get(id);
  const configured = [].concat(read("botchannel") || []).map(byId);
  const texts = [...(guild.channels?.cache?.values?.() || [])]
    .filter((channel) => channel.type === TEXT_TYPE && !QUIET_NAME.test(channel.name || ""))
    .sort((a, b) => (a.rawPosition || 0) - (b.rawPosition || 0));
  const candidates = [
    ...configured, byId(read("panelChannel")),
    ...texts.filter(({ name }) => MUSIC_NAME.test(name)), ...texts.filter(({ name }) => CHAT_NAME.test(name)), ...texts,
  ];
  return candidates.find((channel) => channel && !isVoice(channel) && isUsable(channel, guild, voiceChannel)) || voiceChannel;
}

/** Guarda o canal em que pediram música por comando. */
function rememberPanelChannel(client, channel) {
  const guildId = channel?.guild?.id || channel?.guildId;
  if (!guildId || channel.type !== TEXT_TYPE || client.settings?.get?.(guildId, "panelChannel") === channel.id) return;
  client.settings?.set?.(guildId, channel.id, "panelChannel");
}

/** O painel de um player que já existe só muda de lugar se ninguém o vê onde está. */
function needsPanelChannel({ client, guild, voiceChannel, player }) {
  const channel = client.channels?.cache?.get(player?.textChannelId);
  return !channel || isVoice(channel) || !isUsable(channel, guild, voiceChannel);
}

module.exports = { needsPanelChannel, pickPanelChannel, rememberPanelChannel };
