/** Mensagem de chegada do King em um servidor e os botões que já executam os primeiros comandos. */
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder,
  ModalBuilder, PermissionFlagsBits, TextInputBuilder, TextInputStyle,
} = require("discord.js");
const ee = require("../botconfig/embed.json");
const emojis = require("../botconfig/emojis.json");
const { getDashboardBaseUrl } = require("./dashboardConfig");
const { REPLAY_PREFIX } = require("./playerMessage");
const { runSlashCommand } = require("./slashCommandUtils");

const PLAY_BUTTON = "king-start:play";
const PLAY_MODAL = "king-start:play-modal";
const SEARCH_INPUT = "busca";
const COMMAND_BUTTONS = {
  "king-start:daily": { name: "daily", group: "economia" },
  "king-start:help": { name: "help", group: "info" },
};

const { ViewChannel, SendMessages, EmbedLinks } = PermissionFlagsBits;

/** Só canais em que todos podem conversar: assim a mensagem não cai em regras, avisos ou áreas da equipe. */
function findWelcomeChannel(guild) {
  const me = guild.members.me;
  const isOpen = (channel) => channel?.type === ChannelType.GuildText
    && channel.permissionsFor(me)?.has([ViewChannel, SendMessages, EmbedLinks])
    && channel.permissionsFor(guild.roles.everyone)?.has([ViewChannel, SendMessages]);
  if (isOpen(guild.systemChannel)) return guild.systemChannel;
  return [...guild.channels.cache.values()].filter(isOpen).sort((a, b) => a.rawPosition - b.rawPosition)[0] || null;
}

function createWelcomeMessage(guild) {
  const button = (id, label, emoji, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setEmoji(emoji).setStyle(style);
  const buttons = [
    button(PLAY_BUTTON, "Tocar música", emojis.help_music, ButtonStyle.Primary),
    button("king-start:daily", "Pegar King Coins", emojis.help_economy, ButtonStyle.Success),
    button("king-start:help", "Ver comandos", emojis.help_other),
  ];
  const dashboard = getDashboardBaseUrl();
  if (dashboard) {
    buttons.push(new ButtonBuilder().setLabel("Configurar").setEmoji(emojis.help_settings).setStyle(ButtonStyle.Link).setURL(`${dashboard}/dashboard/${guild.id}`));
  }
  const embed = new EmbedBuilder()
    .setColor(ee.color)
    .setTitle("O King chegou")
    .setDescription([
      "Música, King Coins, jogos e moderação para este servidor. Para começar:",
      "",
      `${emojis.help_music} \`/play\` toca uma música no seu canal de voz`,
      `${emojis.help_economy} \`/daily\` dá King Coins todo dia`,
      `${emojis.help_games} \`/help\` mostra os jogos e todos os comandos`,
      "",
      "Ou use os botões abaixo.",
    ].join("\n"))
    .setFooter({ text: ee.footertext, iconURL: ee.footericon });
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(buttons)] };
}

async function sendWelcomeMessage(guild) {
  const channel = findWelcomeChannel(guild);
  if (!channel) return false;
  try {
    await channel.send(createWelcomeMessage(guild));
    return true;
  } catch (error) {
    console.error("[Chegada] Falha ao enviar a mensagem no servidor:", error?.message || error);
    return false;
  }
}

const createPlayModal = () => new ModalBuilder()
  .setCustomId(PLAY_MODAL)
  .setTitle("Tocar música")
  .addComponents(new ActionRowBuilder().addComponents(
    new TextInputBuilder().setCustomId(SEARCH_INPUT).setLabel("Nome ou link da música").setStyle(TextInputStyle.Short).setMaxLength(300).setRequired(true),
  ));

/** Traduz os botões da chegada e o "Tocar de novo" no comando equivalente, ou null. */
function getQuickStartCommand(interaction) {
  const isButton = interaction.isButton();
  let song = null;
  if (interaction.isModalSubmit() && interaction.customId === PLAY_MODAL) song = interaction.fields.getTextInputValue(SEARCH_INPUT);
  else if (isButton && interaction.customId.startsWith(REPLAY_PREFIX)) song = interaction.customId.slice(REPLAY_PREFIX.length);
  const target = song ? { name: "play", group: "music" } : isButton && COMMAND_BUTTONS[interaction.customId];
  if (!target) return null;
  const args = song ? [song] : [];
  return { group: target.group, command: { name: target.name, runSlash: (client) => runSlashCommand(client, interaction, target.name, args) } };
}

const isPlayButton = (interaction) => interaction.isButton() && interaction.customId === PLAY_BUTTON;

module.exports = { createPlayModal, createWelcomeMessage, findWelcomeChannel, getQuickStartCommand, isPlayButton, sendWelcomeMessage };
