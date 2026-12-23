const { MessageEmbed } = require("discord.js");
const ee = require("../../botconfig/embed.json");
const { runPlaylistAction } = require("../../handlers/playlistActions");
const { parsePlaylistArgs } = require("../../handlers/playlistArgs");

module.exports = {
  name: "playlist",
  category: "Musica",
  aliases: ["pl", "playlists"],
  usage: "playlist <criar|adicionar|tocar|listar|remover> <nome> [| música ou posição] [--servidor]",
  description: "Salva e toca playlists suas ou do servidor",
  cooldown: 3,
  requiredroles: [],
  alloweduserids: [],
  run: async (client, message, args, plusArgs, _member, _text, prefix) => {
    const { member } = message;
    if (!member) return;
    const parsed = parsePlaylistArgs(args);
    if (!parsed.action) {
      const p = prefix || "";
      return message.reply({
        embeds: [new MessageEmbed()
          .setColor(ee.color)
          .setFooter(ee.footertext, ee.footericon)
          .setTitle("Playlists salvas")
          .setDescription([
            `\`${p}playlist criar <nome>\``,
            `\`${p}playlist adicionar <nome> | <música ou link>\` (sem música, adiciona a que está tocando)`,
            `\`${p}playlist tocar <nome>\``,
            `\`${p}playlist listar [nome]\``,
            `\`${p}playlist remover <nome>\` ou \`${p}playlist remover <nome> | <posição>\``,
            "",
            "Coloque `--servidor` no fim para usar as playlists do servidor."
          ].join("\n"))]
      });
    }
    const textChannel = member.guild.channels.cache.get(message.channelId || message.channel?.id);
    const embed = await runPlaylistAction(parsed.action, { client, member, textChannel, ...parsed });
    return message.reply({ embeds: [embed] });
  }
};
