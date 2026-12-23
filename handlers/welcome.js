/** Mensagem de boas-vindas configurada pelo painel. */
const { MessageEmbed } = require("discord.js");

const WELCOME_DEFAULTS = {
  title: "Boas-vindas!",
  message: "Olá, {user}! Que bom ter você em **{server}**. Agora somos {count} membros.",
  color: "#5865F2",
};
const COLOR = /^#[0-9a-f]{6}$/i;

const text = (value, limit) => String(value || "").replace(/\r\n/g, "\n").trim().slice(0, limit);

/** Limites do Discord para título (256) e descrição, com folga para os nomes trocados. */
function normalizeWelcome({ title, message, color } = {}) {
  return {
    title: text(title, 150),
    message: text(message, 1500) || WELCOME_DEFAULTS.message,
    color: COLOR.test(color) ? color : WELCOME_DEFAULTS.color,
  };
}

function fillPlaceholders(template, member) {
  const replacements = {
    user: `<@${member.id}>`,
    username: member.user.username,
    server: member.guild.name,
    count: String(member.guild.memberCount),
  };
  return template.replace(/{(user|username|server|count)}/g, (_raw, name) => replacements[name]);
}

function createWelcomeMessage(member, config) {
  const { title, message, color } = normalizeWelcome(config);
  const embed = new MessageEmbed().setColor(color).setDescription(fillPlaceholders(message, member));
  // Menções não funcionam em títulos, então {user} vira o nome.
  if (title) embed.setTitle(fillPlaceholders(title.replace(/{user}/g, "{username}"), member).slice(0, 256));
  const avatar = member.user.displayAvatarURL?.();
  if (avatar) embed.setThumbnail(avatar);
  return { content: `<@${member.id}>`, embeds: [embed], allowedMentions: { users: [member.id] } };
}

async function sendWelcome(client, member) {
  if (member.user.bot) return false;
  const get = (key) => client.settings.get(member.guild.id, key);
  const channelId = get("welcomeChannelId");
  if (get("welcomeEnabled") !== true || !channelId) return false;
  const channel = member.guild.channels.cache.get(channelId)
    || await member.guild.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased?.()) return false;
  await channel.send(createWelcomeMessage(member, {
    title: get("welcomeTitle") ?? WELCOME_DEFAULTS.title,
    message: get("welcomeMessage"),
    color: get("welcomeColor"),
  }));
  return true;
}

module.exports = { WELCOME_DEFAULTS, createWelcomeMessage, normalizeWelcome, sendWelcome };
