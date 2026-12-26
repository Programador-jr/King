const { ChannelType } = require("discord.js");
const { cancelIfStaying, startLeave } = require("../../handlers/leaveCountdown");
const { getListenerIds } = require("../../handlers/skipVote");
const { isStay247 } = require("../../handlers/stay247");

module.exports = async (client, oldState, newState) => {
    // Mudo, câmera e transmissão também chegam aqui, mas não mudam quem está no canal.
    if (oldState.channelId === newState.channelId) return;
    const guild = newState.guild || oldState.guild || oldState.channel?.guild;
    const botVoice = guild?.me?.voice;
    const botChannel = botVoice?.channel;
    if (!botChannel) return;

    if (newState.id === client.user.id && botChannel.type === ChannelType.GuildStageVoice && botVoice.suppress) {
        await botVoice.setSuppressed(false).catch((error) => console.log(String(error).grey));
    }

    if (![oldState.channelId, newState.channelId].includes(botChannel.id)) return;
    if (getListenerIds(botChannel).length > 0) return cancelIfStaying(client, guild.id);
    // Entrando no canal, o bot ainda pode não ter um player.
    if (newState.id === client.user.id || isStay247(client, guild.id)) return;
    if (client.lavalink.getPlayer(guild.id)) startLeave(client, guild.id, "alone");
    else await botVoice.disconnect().catch(() => {});
};
