const { MessageEmbed, PermissionFlagsBits } = require("discord.js");
const ee = require("../../botconfig/embed.json");
const { ALL_THEMES, DEFAULT_ROUNDS, ROUND_CHOICES, startGuessGame, themes } = require("../../handlers/guessSong");

const { Connect, Speak, ViewChannel, SendMessages, EmbedLinks } = PermissionFlagsBits;

/** Motivo para não começar, ou null. */
function getProblem(client, member, textChannel) {
  const channel = member?.voice?.channel;
  if (!channel) return "Entre em um canal de voz primeiro.";
  const me = member.guild.members.me;
  if (me.voice?.channelId && me.voice.channelId !== channel.id) return `Já estou em outro canal: <#${me.voice.channelId}>.`;
  if (!channel.permissionsFor(me)?.has([ViewChannel, Connect, Speak])) return "Não tenho permissão para entrar e falar nesse canal de voz.";
  if (channel.full && !me.voice?.channelId) return "O canal de voz está cheio.";
  if (!textChannel?.permissionsFor?.(me)?.has([ViewChannel, SendMessages, EmbedLinks])) return "Não tenho permissão para enviar mensagens neste canal.";
  if (client.lavalink.guessGames.has(member.guild.id)) return "Já há uma partida em andamento neste servidor.";
  if (client.lavalink.getQueue(member.guild.id)?.songs?.length) return "Há música tocando. Espere a fila acabar ou use `/stop` antes de começar.";
  return null;
}

module.exports = {
  name: "adivinhe",
  aliases: ["adivinha", "adivinheamusica", "quemusica"],
  usage: "adivinhe [tema] [rodadas]",
  description: "Adivinhe a música que o King está tocando e ganhe King Coins.",
  category: "Jogos",
  cooldown: 5,
  run: async (client, message, args) => {
    const values = args.filter(Boolean).map((value) => String(value).toLowerCase());
    const theme = values.find((value) => themes[value]) || ALL_THEMES;
    const rounds = values.map(Number).find((value) => ROUND_CHOICES.includes(value)) || DEFAULT_ROUNDS;
    const reply = (color, title, description) => message.reply({ embeds: [new MessageEmbed().setColor(color).setTitle(title).setDescription(description).setFooter(ee.footertext, ee.footericon)] });

    // O chat da partida precisa do canal real, e não da resposta do comando de barra.
    const textChannel = client.channels.cache.get(message.channelId || message.channel?.id);
    const problem = getProblem(client, message.member, textChannel);
    if (problem) return reply(ee.wrongcolor, "Não dá para começar agora", problem);
    const game = startGuessGame({ client, voiceChannel: message.member.voice.channel, textChannel, host: message.author, theme, rounds });
    if (!game) return reply(ee.wrongcolor, "Não dá para começar agora", "Já há uma partida em andamento neste servidor.");
    const themeName = themes[theme]?.label || "Todos";
    return reply(ee.color, "Adivinhe a música", `Tema: **${themeName}**. Rodadas: **${rounds}**.\nVou tocar um trecho. O primeiro a escrever o nome da música no chat ganha King Coins.`);
  },
};
