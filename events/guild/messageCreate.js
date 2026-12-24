//Import Modules
const config = require(`../../botconfig/config.json`);
const ee = require(`../../botconfig/embed.json`);
const settings = require(`../../botconfig/settings.json`);
const { onCoolDown, replacemsg } = require(`../../handlers/functions`);
const { recordCommand } = require("../../handlers/usage");
const Discord = require(`discord.js`);
const { getBotBan, createBotBanEmbed } = require("../../handlers/devUtils");
const { hasCommandMemberPermission } = require("../../handlers/moderationUtils");

function escapeRegex(str) {
    try {
      return str.replace(/[.*+?^${}()|[\]\\]/g, `\\$&`);
    } catch {
      return str;
    }
}

module.exports = async (client, message) => {
    if(!message.guild || !message.channel || message.author.bot) return;
    if(message.channel.partial) await message.channel.fetch();
    if(message.partial) await message.fetch();

    const botBan = await getBotBan(message.author.id);
    if (botBan) {
      return message.reply({
        embeds: [createBotBanEmbed(client, botBan)]
      }).catch(() => {});
    }
    
    client.settings.ensure(message.guild.id, {
      prefix: config.prefix,
      welcomeEnabled: false,
      welcomeChannelId: null,
      welcomeMessage: "Bem-vindo(a) {user} ao {server}!",
      welcomeEmbed: null,
      welcomeDmEnabled: false,
      welcomeDmMessage: "Olá {user}! Bem-vindo(a) ao {server}!",
      welcomeAutoRoles: [],
      automodEnabled: false,
      automodLogChannelId: null,
      automodLogWebhook: null,
      automodLogType: "channel",
      automodLogMessage: '{user} | {type} | {reason}',
      automodBypassRoles: [],
      automodMuteRole: null,
      automodPenalty1: "none",
      automodPenalty2: "mute",
      automodPenalty3: "kick",
      automodAntiSpamEnabled: false,
      automodAntiSpamMaxMessages: 5,
      automodAntiSpamMaxSeconds: 3,
      automodAntiLinksEnabled: false,
      automodAntiInviteEnabled: false,
      automodAntiWordsEnabled: false,
      automodAntiWordsList: [],
      automodAntiWordsWarnMessage: "Você usou palavras proibidas neste servidor.",
        automodAntiNewAccountsEnabled: false,
        automodAntiNewAccountsMinDays: 1,
        casinoMinBet: 50,
        casinoMaxBet: 250000,
        casinoCooldownSeconds: 5,
        casinoLogChannelId: null,
        casinoSuspiciousBetThreshold: 100000
    });
    
    if (client.automodHandler) {
      try {
        const violations = await client.automodHandler.checkMessage(message);
        
        if (violations && violations.length > 0) {
          for (const violation of violations) {
            console.log(`[AutoMod] Violação: ${violation.type} - ${violation.reason}`);
            
            await message.delete().catch(() => {});
            
            const penaltyResult = await client.automodHandler.applyPenalty(
              message.member, 
              violation.type,
              violation.type === "antiWords" ? client.automodHandler.getSettings(message.guild.id).antiWords.warnMessage : null
            );
            
            const dmEmbed = new Discord.EmbedBuilder()
              .setColor("Red")
              .setTitle(`⚠️ Você violou a regra: ${client.automodHandler._getRuleName(violation.type)}`)
              .setDescription(penaltyResult.message)
              .addFields([
                { name: "Canal", value: message.channel.toString(), inline: true },
                { name: "Servidor", value: message.guild.name, inline: true },
                { name: "Suas infrações", value: `${penaltyResult.infractionCount}`, inline: true },
                { name: "Próxima penalidade", value: penaltyResult.penaltyText, inline: true }
              ])
              .setFooter({ text: "Sistema de Auto-Moderação" })
              .setTimestamp();
            
            await message.author.send({ embeds: [dmEmbed] }).catch(() => {});
            
            await client.automodHandler.logViolation(message.guild, {
              ...violation,
              reason: `${penaltyResult.message} [${penaltyResult.penaltyText}]`
            }, message, message.member);
          }
          return;
        }
      } catch (e) {
        console.error("[AutoMod] Erro ao verificar mensagem:", e);
      }
    }
client.settings.ensure(message.guild.id, {
      defaultvolume: 50,
      defaultautoplay: false,
      stay247: false,
      defaultfilters: [],
      djroles: [],
      botchannel: [],
      musicChannels: [],
      confessionChannel: null,
      moderationRoles: [],
      moderationLogEnabled: false,
      moderationLogType: "channel",
      moderationLogChannelId: null,
        moderationLogWebhook: null,
        mixDefault: "youtube",
        casinoMinBet: 50,
        casinoMaxBet: 250000,
        casinoCooldownSeconds: 5,
        casinoLogChannelId: null,
        casinoSuspiciousBetThreshold: 100000
      })
    let prefix = client.settings.get(message.guild.id, "prefix") || config.prefix
    const prefixRegex = new RegExp(`^(<@!?${client.user.id}>|${escapeRegex(prefix)})`);
    if(!prefixRegex.test(message.content)) return;
    const [, mPrefix] = message.content.match(prefixRegex);
    const args = message.content.slice(mPrefix.length).trim().split(/ +/).filter(Boolean);
    const cmd = args.length > 0 ? args.shift().toLowerCase() : null;
    if(!cmd || cmd.length == 0){
        if(mPrefix.includes(client.user.id)){
            message.reply({embeds: [new Discord.MessageEmbed().setColor(ee.color).setFooter(ee.footertext, ee.footericon).setTitle(`:thumbsup: **Meu prefixo aqui é __\`${prefix}\`__**`)]})
        }
        return;
    }
    let command = client.commands.get(cmd);
    if(!command) command = client.commands.get(client.aliases.get(cmd));
    if (command) {
      // Verificação de canais de música
      const musicChannels = client.settings.get(message.guild.id, "musicChannels") || [];
      const isMusicCommand = command.category === "Musica";
      
      if (isMusicCommand && musicChannels.length > 0) {
        if (!musicChannels.includes(message.channel.id) && !message.member.permissions.has("ADMINISTRATOR")) {
          return message.reply({
            embeds: [new Discord.MessageEmbed()
              .setColor(ee.wrongcolor)
              .setFooter(ee.footertext, ee.footericon)
              .setTitle(`${client.allEmojis.x} **Este comando só pode ser usado em canais específicos!**`)
              .setDescription(`Por favor, use em um desses canais:\n> ${musicChannels.map(c => `<#${c}>`).join(", ")}`)
            ]
          });
        }
      }

      let botchannels = client.settings.get(message.guild.id, `botchannel`);
      if(!botchannels || !Array.isArray(botchannels)) botchannels = [];
        if (botchannels.length > 0) {
            if (!botchannels.includes(message.channel.id) && !message.member.permissions.has("ADMINISTRATOR")) {
               return message.reply({
                 embeds: [new Discord.MessageEmbed()
                 .setColor(ee.wrongcolor)
                 .setFooter(ee.footertext, ee.footericon)
                 .setTitle(`${client.allEmojis.x} **Você não tem permissão para usar este comando aqui!**`)
                  .setDescription(`Por favor, faça isso em um desses canais:\n> ${botchannels.map(c=>`<#${c}>`).join(", ")}`)
                ]
               })
            }
        }
        //Check if user is on cooldown with the cmd, with Tomato#6966's Function from /handlers/functions.js
        if (onCoolDown(message, command)) {
          return message.reply({
            embeds: [new Discord.MessageEmbed()
              .setColor(ee.wrongcolor)
              .setFooter(ee.footertext, ee.footericon)
              .setTitle(replacemsg(settings.messages.cooldown, {
                prefix: prefix,
                command: command,
                timeLeft: onCoolDown(message, command)
              }))]
          });
        }
        try {
          //if Command has specific permission return error
          if (command.memberpermissions && command.memberpermissions.length > 0 && !hasCommandMemberPermission(client, message, command)) {
            return message.reply({ embeds: [new Discord.MessageEmbed()
                .setColor(ee.wrongcolor)
                .setFooter(ee.footertext, ee.footericon)
                .setTitle(replacemsg(settings.messages.notallowed_to_exec_cmd.title))
                .setDescription(replacemsg(settings.messages.notallowed_to_exec_cmd.description.memberpermissions, {
                  command: command,
                  prefix: prefix
                }))]
            }).then(msg => {setTimeout(()=>{msg.delete().catch((e) => {console.log(String(e).grey)})}, settings.timeout.notallowed_to_exec_cmd.memberpermissions)}).catch((e) => {console.log(String(e).grey)});
          }
          //if Command has specific needed roles return error
          if (command.requiredroles && command.requiredroles.length > 0 && message.member.roles.cache.size > 0 && !message.member.roles.cache.some(r => command.requiredroles.includes(r.id))) {
            return message.reply({embeds: [new Discord.MessageEmbed()
              .setColor(ee.wrongcolor)
              .setFooter(ee.footertext, ee.footericon)
              .setTitle(replacemsg(settings.messages.notallowed_to_exec_cmd.title))
              .setDescription(replacemsg(settings.messages.notallowed_to_exec_cmd.description.requiredroles, {
                command: command,
                prefix: prefix
              }))]
            }).then(msg => {setTimeout(()=>{msg.delete().catch((e) => {console.log(String(e).grey)})}, settings.timeout.notallowed_to_exec_cmd.requiredroles)}).catch((e) => {console.log(String(e).grey)});
            
          }
          //if Command has specific users return error
          if (command.alloweduserids && command.alloweduserids.length > 0 && !command.alloweduserids.includes(message.author.id)) {
            return message.reply({embeds: [new Discord.MessageEmbed()
              .setColor(ee.wrongcolor)
              .setFooter(ee.footertext, ee.footericon)
              .setTitle(replacemsg(settings.messages.notallowed_to_exec_cmd.title))
              .setDescription(replacemsg(settings.messages.notallowed_to_exec_cmd.description.alloweduserids, {
                command: command,
                prefix: prefix
              }))]
            }).then(msg => {setTimeout(()=>{msg.delete().catch((e) => {console.log(String(e).grey)})}, settings.timeout.notallowed_to_exec_cmd.alloweduserids)}).catch((e) => {console.log(String(e).grey)});
          }
          //if command has minimum args, and user dont entered enough, return error
          if(command.minargs && command.minargs > 0 && args.length < command.minargs) {
            return message.reply({embeds: [new Discord.MessageEmbed()
              .setColor(ee.wrongcolor)
              .setFooter(ee.footertext, ee.footericon)
              .setTitle(`${client.allEmojis.x} Uso de comando errado!`)
              .setDescription(command.argsmissing_message && command.argsmissing_message.trim().length > 0 ? command.argsmissing_message : command.usage ? `Uso: ` + command.usage : `Uso de comando errado`)]
            }).then(msg => {setTimeout(()=>{msg.delete().catch((e) => {console.log(String(e).grey)})}, settings.timeout.minargs)}).catch((e) => {console.log(String(e).grey)});
          }
          //if command has maximum args, and user enters too many, return error
          if(command.maxargs && command.maxargs > 0 && args.length > command.maxargs) {
            return message.reply({embeds: [new Discord.MessageEmbed()
              .setColor(ee.wrongcolor)
              .setFooter(ee.footertext, ee.footericon)
              .setTitle(`${client.allEmojis.x} Uso de comando errado!`)
              .setDescription(command.argstoomany_message && command.argstoomany_message.trim().length > 0 ? command.argstoomany_message : command.usage ? `Uso: ` + command.usage : `Uso de comando errado`)]
            }).then(msg => {setTimeout(()=>{msg.delete().catch((e) => {console.log(String(e).grey)})}, settings.timeout.maxargs)}).catch((e) => {console.log(String(e).grey)});
          }
          
          //if command has minimum args (splitted with `++`), and user dont entered enough, return error
          if(command.minplusargs && command.minplusargs > 0 && args.join(` `).split(`++`).filter(Boolean).length < command.minplusargs) {
            return message.reply({embeds: [new Discord.MessageEmbed()
              .setColor(ee.wrongcolor)
              .setFooter(ee.footertext, ee.footericon)
              .setTitle(`${client.allEmojis.x} Uso de comando errado!`)
              .setDescription(command.argsmissing_message && command.argsmissing_message.trim().length > 0 ? command.argsmissing_message : command.usage ? `Uso: ` + command.usage : `Uso de comando errado`)]
            }).then(msg => {setTimeout(()=>{msg.delete().catch((e) => {console.log(String(e).grey)})}, settings.timeout.minplusargs)}).catch((e) => {console.log(String(e).grey)});
          }
          //if command has maximum args (splitted with `++`), and user enters too many, return error
          if(command.maxplusargs && command.maxplusargs > 0 && args.join(` `).split(`++`).filter(Boolean).length > command.maxplusargs) {
            return message.reply({embeds: [new Discord.MessageEmbed()
              .setColor(ee.wrongcolor)
              .setFooter(ee.footertext, ee.footericon)
              .setTitle(`${client.allEmojis.x} Uso de comando errado!`)
              .setDescription(command.argstoomany_message && command.argstoomany_message.trim().length > 0 ? command.argsmissing_message : command.usage ? `Uso: ` + command.usage : `Uso de comando errado`)]
            }).then(msg => {setTimeout(()=>{msg.delete().catch((e) => {console.log(String(e).grey)})}, settings.timeout.maxplusargs)}).catch((e) => {console.log(String(e).grey)});
          }
          recordCommand(client, { name: command.name, source: "prefix", userId: message.author.id, guildId: message.guild.id });
          // Run command and await promise rejections to avoid unhandled crashes.
          await Promise.resolve(
            command.run(
              client,
              message,
              args,
              args.join(` `).split(`++`).filter(Boolean),
              message.member,
              args.join(` `),
              prefix
            )
          );
        } catch (error) {
          if (settings.somethingwentwrong_cmd) {
            return message.reply({
              embeds: [new Discord.MessageEmbed()
                .setColor(ee.wrongcolor)
                .setFooter(ee.footertext, ee.footericon)
                .setTitle(replacemsg(settings.messages.somethingwentwrong_cmd.title, {
                  prefix: prefix,
                  command: command
                }))
                .setDescription(replacemsg(settings.messages.somethingwentwrong_cmd.description, {
                  error: error,
                  prefix: prefix,
                  command: command
                }))]
            }).then(msg => {setTimeout(()=>{msg.delete().catch((e) => {console.log(String(e).grey)})}, 4000)}).catch((e) => {console.log(String(e).grey)});
          }
        }
      } else {
        return message.reply({
          embeds: [new Discord.MessageEmbed()
            .setColor(ee.wrongcolor)
            .setFooter(ee.footertext, ee.footericon)
            .setTitle(`${client.allEmojis.x} **Comando nao encontrado. Use \`${prefix}help\`.**`)]
        });
      }
};
