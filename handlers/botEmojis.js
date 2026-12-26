/**
 * Cadastra artes como emojis do próprio bot, que funcionam em qualquer servidor.
 * Envia só os que faltam: para trocar um desenho, apague o emoji no portal do Discord e reinicie.
 */
async function syncBotEmojis(client, emojis, onReady) {
  const manager = client.application.emojis;
  const existing = new Map([...(await manager.fetch()).values()].map((emoji) => [emoji.name, emoji]));
  for (const { key, name, file } of emojis) {
    const emoji = existing.get(name) || await manager.create({ name, attachment: file });
    onReady(key, `<:${name}:${emoji.id}>`);
  }
}

module.exports = { syncBotEmojis };
