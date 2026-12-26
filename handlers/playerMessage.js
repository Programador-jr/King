/** Painel da música no Discord: capa, controles, próximas músicas e menu, tudo em um cartão. */
const {
  ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, MessageFlags, SectionBuilder,
  SeparatorBuilder, StringSelectMenuBuilder, TextDisplayBuilder, ThumbnailBuilder, escapeMarkdown,
} = require("discord.js");
const ee = require("../botconfig/embed.json");
const { ICONS } = require("./playerIcons");

const DISC_FILE = "disco.png";
const MENU_ID = "player:menu";
const REPLAY_PREFIX = "king-replay:";
const MAX_CUSTOM_ID = 100;
const MAX_TITLE = 150;
const NEXT_SHOWN = 3;
const VOLUME_STEP = 10;
const FILTERS = { nightcore: "Nightcore", bassboost: "Bassboost", "8d": "8D", vaporwave: "Vaporwave", karaoke: "Karaokê" };

const accent = Number.parseInt(ee.color.slice(1), 16);
const text = (content) => new TextDisplayBuilder().setContent(content);
/** Colchetes no título quebrariam o link. */
const cleanTitle = (title) => escapeMarkdown(String(title || "Música").slice(0, MAX_TITLE).replace(/\[/g, "(").replace(/\]/g, ")"));
const linkTitle = (title, url) => (/^https?:\/\//.test(url || "") ? `[${cleanTitle(title)}](${url})` : cleanTitle(title));
const cleanArtist = (artist) => cleanTitle(String(artist).replace(/ - Topic$/, ""));
const mention = (user) => (/^\d{17,20}$/.test(user?.id) ? `<@${user.id}>` : cleanTitle(user?.username || "Desconhecido"));

const button = (id, emoji, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setEmoji(emoji).setStyle(style);

function describeTime(queue, song, endAt) {
  if (song.isStream) return "Ao vivo";
  if (queue.paused) return `Pausada, dura ${song.formattedDuration}`;
  // O Discord atualiza a contagem sozinho, sem precisar editar a mensagem.
  return `${song.formattedDuration}, termina <t:${endAt}:R>`;
}

function createMenu(queue) {
  const active = queue.filters?.names || [];
  const option = (value, label, emoji, description) => ({ value, label, emoji, ...(description && { description }) });
  return new StringSelectMenuBuilder().setCustomId(MENU_ID).setPlaceholder("Mais opções").addOptions([
    option("autoplay", queue.autoplay ? "Desligar fila infinita" : "Ligar fila infinita", ICONS.autoplay, "Sempre com músicas relacionadas, sem repetir"),
    option("rewind", "Voltar 10 segundos", ICONS.previous),
    option("forward", "Avançar 10 segundos", ICONS.skip),
    option("volume-up", "Aumentar volume", ICONS.volume, `Agora em ${queue.volume}%`),
    option("volume-down", "Diminuir volume", ICONS.volume, `Agora em ${queue.volume}%`),
    option("filter:none", "Sem filtro", ICONS.filter, active.length ? `Tira: ${active.join(", ").slice(0, 80)}` : "Nenhum filtro ligado"),
    ...Object.entries(FILTERS).map(([value, label]) => option(`filter:${value}`, `Filtro ${label}`, ICONS.filter, active.includes(value) ? "Ligado" : undefined)),
  ]);
}

/** endAt em segundos. disc é o PNG do disco, ou null para usar a capa comum. */
function createPlayerMessage({ queue, endAt, disc, dashboardUrl }) {
  const [song, ...next] = queue.songs;
  const looping = queue.repeatMode === 2;
  const details = [song.auto ? "Escolhida pela fila infinita" : `Pedida por ${mention(song.user)}`, describeTime(queue, song, endAt)];
  const states = [queue.autoplay && "fila infinita", looping && "fila em loop", queue.filters?.names?.length && `filtro ${queue.filters.names.join(", ").slice(0, 100)}`].filter(Boolean);

  const header = new SectionBuilder()
    .addTextDisplayComponents(
      text(`-# ${[queue.paused ? "Pausada" : "Tocando agora", ...states].join(" · ")}\n### ${linkTitle(song.name, song.url)}${song.artist ? `\n${cleanArtist(song.artist)}` : ""}`),
      text(details.map((line) => `-# ${line}`).join("\n")),
    )
    .setThumbnailAccessory(new ThumbnailBuilder().setURL(disc ? `attachment://${DISC_FILE}` : song.thumbnail || ee.footericon));

  const controls = new ActionRowBuilder().addComponents(
    button("5", ICONS.shuffle).setDisabled(next.length < 2),
    button("previous", ICONS.previous).setDisabled(!queue.previousSongs?.length),
    button("3", queue.paused ? ICONS.play : ICONS.pause, ButtonStyle.Primary),
    button("1", ICONS.skip).setDisabled(!next.length),
    button("7", ICONS.loop, looping ? ButtonStyle.Success : ButtonStyle.Secondary),
  );
  const extras = new ActionRowBuilder().addComponents(
    button("10", ICONS.lyrics).setLabel("Letra"),
    new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(`${dashboardUrl}/queue/${queue.id}`).setEmoji(ICONS.queue).setLabel("Fila ao vivo"),
    button("2", ICONS.stop, ButtonStyle.Danger),
  );

  const container = new ContainerBuilder().setAccentColor(accent)
    .addSectionComponents(header)
    .addActionRowComponents(controls, extras)
    .addSeparatorComponents(new SeparatorBuilder());
  const upcoming = next.slice(0, NEXT_SHOWN).map(({ name }, index) => `${index + 1}. ${cleanTitle(name)}`);
  if (next.length > NEXT_SHOWN) upcoming.push(`-# e mais ${next.length - NEXT_SHOWN}`);
  container
    .addTextDisplayComponents(text(upcoming.length ? `-# A seguir\n${upcoming.join("\n")}` : "-# A seguir\nNada na fila. Peça outra com `/play` ou ligue a fila infinita em Mais opções."))
    .addActionRowComponents(new ActionRowBuilder().addComponents(createMenu(queue)));

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
    files: disc ? [new AttachmentBuilder(disc, { name: DISC_FILE })] : [],
    // Na edição, troca o disco em vez de juntar outra cópia.
    attachments: [],
    allowedMentions: { parse: [] },
  };
}

/** Uma linha só, para o histórico de músicas não ocupar o canal. */
function createFinishedMessage(song) {
  const line = text(`-# Tocou ${linkTitle(song.name, song.url)}, ${song.auto ? "da fila infinita" : `pedida por ${mention(song.user)}`}`);
  const customId = `${REPLAY_PREFIX}${song.url || ""}`;
  const canReplay = Boolean(song.url) && customId.length <= MAX_CUSTOM_ID;
  const component = canReplay
    ? new SectionBuilder().addTextDisplayComponents(line).setButtonAccessory(button(customId, ICONS.replay).setLabel("Tocar de novo"))
    : line;
  return { flags: MessageFlags.IsComponentsV2, components: [component], files: [], attachments: [], allowedMentions: { parse: [] } };
}

module.exports = { MENU_ID, REPLAY_PREFIX, VOLUME_STEP, createFinishedMessage, createPlayerMessage };
