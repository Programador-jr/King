const getBotData = (client) => ({
  avatar: client.user.displayAvatarURL({ size: 128 }),
  avatar512: client.user.displayAvatarURL({ size: 512 }),
  username: client.user.username,
  id: client.user.id,
  guildCount: client.guilds.cache.size,
  guilds: client.guilds.cache,
  settings: client.settings,
  discord: client.user,
  distube: {
    getQueue: (guildId) => client.distube.getQueue(guildId)
  }
});

const getQueueBotData = (client) => {
  const data = getBotData(client);
  data.getQueue = (guildId) => client.distube.getQueue(guildId);
  return data;
};

module.exports = { getBotData, getQueueBotData };
