const {
	MessageEmbed,
	Message
} = require("discord.js");
const config = require("../../botconfig/config.json");
const ee = require("../../botconfig/embed.json");
const settings = require("../../botconfig/settings.json");
const { requestSkip } = require("../../handlers/skipVote");
module.exports = {
	name: "skip", //the command name for the Slash Command

	category: "Musica",
	aliases: ["s", "proximo", "pular"],
	usage: "skip",

	description: "Pula a faixa atual", //the command description for Slash Command Overview
	cooldown: 5,
	requiredroles: [], //Only allow specific Users with a Role to execute a Command [OPTIONAL]
	alloweduserids: [], //Only allow specific Users to execute a Command [OPTIONAL]
	run: async (client, message, args) => {
		try {
			//things u can directly access in an interaction!
			const {
				member,
				channelId,
				guildId,
				applicationId,
				commandName,
				deferred,
				replied,
				ephemeral,
				options,
				id,
				createdTimestamp
			} = message;
			if (!member) return message.reply({
				flags: 64,
				embeds: [new MessageEmbed()
					.setColor(ee.wrongcolor)
					.setTitle(`${client.allEmojis.x} Este comando só funciona em servidores.`)
				]
			});
			const {
				guild
			} = member;
			const {
				channel
			} = member.voice;
			if (!channel) return message.reply({
				embeds: [
					new MessageEmbed().setColor(ee.wrongcolor).setTitle(`${client.allEmojis.x} **Por favor junte-se ${guild.me.voice.channel ? "ao meu" : "a um"} Canal de voz primeiro!**`)
				],

			})
			if (channel.guild.me.voice.channel && channel.guild.me.voice.channel.id != channel.id) {
				return message.reply({
					embeds: [new MessageEmbed()
						.setColor(ee.wrongcolor)
						.setFooter(ee.footertext, ee.footericon)
						.setTitle(`${client.allEmojis.x} Entre no __meu__ canal de voz!`)
						.setDescription(`<#${guild.me.voice.channel.id}>`)
					],
				});
			}
			try {
				let newQueue = client.distube.getQueue(guildId);
				if (!newQueue || !newQueue.songs || newQueue.songs.length == 0) return message.reply({
					embeds: [
						new MessageEmbed().setColor(ee.wrongcolor).setTitle(`${client.allEmojis.x} **Eu não estou tocando nada agora!**`)
					],
				})
				const vote = requestSkip({ client, member, queue: newQueue });
				if (vote.status === "no-next" || vote.status === "other-channel") {
					return message.reply({
						embeds: [new MessageEmbed()
							.setColor(ee.wrongcolor)
							.setFooter(ee.footertext, ee.footericon)
							.setTitle(`${client.allEmojis.x} **${vote.status === "no-next" ? "Não há música para pular." : "Entre no meu canal de voz para votar!"}**`)
						],
					});
				}
				if (vote.status === "voted" || vote.status === "repeated") {
					return message.reply({
						embeds: [new MessageEmbed()
							.setColor(ee.color)
							.setFooter(ee.footertext, ee.footericon)
							.setTitle(`**${vote.status === "repeated" ? "Você já votou para pular" : "Voto para pular registrado"}: ${vote.votes}/${vote.needed}**`)
							.setDescription("Quem mais estiver ouvindo pode votar com o mesmo comando ou com o botão de pular. DJs pulam sem votação.")
						],
					});
				}
				const hasNext = newQueue.songs.length > 1 || newQueue.autoplay;
				const skipped = hasNext ? "Pulei para a próxima música!" : "Música pulada. Não há outra na fila.";
				await newQueue.skip();
				message.reply({
					embeds: [new MessageEmbed()
					  .setColor(ee.color)
					  .setTimestamp()
					  .setTitle(vote.status === "passed" ? `⏭ **Votação aprovada (${vote.votes}/${vote.needed}). ${skipped}**` : `⏭ **${skipped}**`)
					  .setFooter(`Ação por: ${member.user.tag}`, member.user.displayAvatarURL({dynamic: true}))]
				})
			} catch (e) {
				console.log(e.stack ? e.stack : e)
				message.reply({
					content: `${client.allEmojis.x} | Erro: `,
					embeds: [
						new MessageEmbed().setColor(ee.wrongcolor)
						.setDescription(`\`\`\`${e}\`\`\``)
					],

				})
			}
		} catch (e) {
			console.log(String(e.stack).bgRed)
		}
	}
}
