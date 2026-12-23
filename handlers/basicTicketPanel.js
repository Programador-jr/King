/** Painel de tickets padrão, criado pelos comandos. Os personalizados vêm do dashboard. */
const { MessageActionRow, MessageButton, MessageEmbed } = require("discord.js");
const ee = require("../botconfig/embed.json");
const TicketHandler = require("./tickets");
const { makePanelButtonCustomId } = require("./ticketPanelIdentity");

/** Publica o painel no canal e o registra. O canal precisa ser o real, não a resposta de um slash. */
async function publishBasicPanel(client, guild, channel) {
  client.ticketHandler ||= new TicketHandler(client);
  const id = `panel-${Date.now()}`;
  const customId = makePanelButtonCustomId(id, 0);
  const label = "🎫 Criar Ticket";
  const embed = new MessageEmbed()
    .setColor(ee.color)
    .setTitle("🎫 Central de Tickets")
    .setDescription("Precisa de ajuda? Clique no botão abaixo para criar um ticket.")
    .setFooter({ text: ee.footertext, iconURL: ee.footericon });
  const button = new MessageButton().setCustomId(customId).setLabel(label).setStyle("PRIMARY");
  const message = await channel.send({ embeds: [embed], components: [new MessageActionRow().addComponents(button)] });

  const settings = client.settings.get(guild.id) || {};
  await client.ticketHandler.createPanel(guild.id, {
    id,
    channelId: channel.id,
    messageId: message.id,
    categoryId: settings.ticketCategory || null,
    useCategory: Boolean(settings.ticketCategory),
    embeds: [embed.toJSON()],
    buttons: [{ customId, label, style: "Primary" }],
    supportRoles: settings.ticketRoles || [],
    webhookUrl: settings.ticketWebhook || null
  });
  client.settings.set(guild.id, channel.id, "ticketPanelChannelId");
  client.settings.set(guild.id, message.id, "ticketPanelMessageId");
  return message;
}

/** Troca o último painel criado por comando por um novo, com as configurações atuais. */
async function replaceBasicPanel(client, guild, channel) {
  const oldChannelId = client.settings.get(guild.id, "ticketPanelChannelId");
  const oldMessageId = client.settings.get(guild.id, "ticketPanelMessageId");
  await publishBasicPanel(client, guild, channel);
  if (!oldMessageId) return;
  await client.ticketHandler.deletePanel(guild.id, oldMessageId);
  const oldMessage = await guild.channels.cache.get(oldChannelId)?.messages.fetch(oldMessageId).catch(() => null);
  await oldMessage?.delete().catch(() => {});
}

module.exports = { publishBasicPanel, replaceBasicPanel };
