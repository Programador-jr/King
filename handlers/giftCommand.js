/** Resposta comum aos comandos presentear e pay. */
const { MessageEmbed } = require("discord.js");
const ee = require("../botconfig/embed.json");
const { announceRewards, coins, recordProgress } = require("./economyProgress");
const { parseGift, sendGift } = require("./gifts");
const { deferSlashReply } = require("./slashCommandUtils");

const MENTION = /^<@!?\d+>$/;

/** A pessoa e o presente podem vir em qualquer ordem. */
async function runGiftCommand(client, message, args, { usage, onlyCoins = false }) {
  await deferSlashReply(message);
  const fail = (description) => message.reply({
    embeds: [new MessageEmbed().setColor(ee.wrongcolor).setTitle(`${client.allEmojis.x} Presente não enviado`).setDescription(description)],
  });
  const recipientId = message.mentions.users.first()?.id || args.find((text) => /^\d{17,20}$/.test(text));
  if (!recipientId) return fail(`Diga quem vai receber.\n\n**Uso:** \`${usage}\``);
  const gift = parseGift(args.find((text) => !MENTION.test(text) && text !== recipientId));
  if (!gift || (onlyCoins && !gift.amount)) {
    return fail(`${onlyCoins ? "Informe uma quantia válida, como `5.000`." : "Informe uma quantia, como `5.000`, ou o código de um item global, como `G3`."}\n\n**Uso:** \`${usage}\``);
  }

  const { error, recipient, amount, item, balance, notified } = await sendGift(client, message.author, recipientId, gift);
  if (error) return fail(error);
  const embed = new MessageEmbed()
    .setColor(ee.color)
    .setTitle(`${client.allEmojis.check_mark} Presente enviado`)
    .setDescription(`${message.author} enviou ${item ? `**${item.name}**` : coins(amount)} para ${recipient}.`)
    .addField("Seu novo saldo", coins(balance), true)
    .setFooter(ee.footertext, ee.footericon);
  if (item) embed.addField("Preço", coins(item.price), true);
  // Com as mensagens privadas fechadas, a menção no canal é o aviso.
  await message.reply({ ...(!notified && { content: `${recipient}, você recebeu um presente!`, allowedMentions: { users: [recipient.id], repliedUser: true } }), embeds: [embed] });
  if (!item) return undefined;
  return announceRewards(message.channel, message.author.id, await recordProgress(message.author.id, { stats: { purchases: 1 } }));
}

module.exports = { runGiftCommand };
