const { MessageEmbed } = require("discord.js");
const ee = require("../../botconfig/embed.json");
const { isStay247, setStay247 } = require("../../handlers/stay247");

const ON = ["on", "ligar", "ativar", "sim"];
const OFF = ["off", "desligar", "desativar", "nao", "não"];

module.exports = {
  name: "247",
  category: "Musica",
  aliases: ["24/7", "24h"],
  usage: "247 [ligar|desligar]",
  description: "Mantém o bot no canal de voz mesmo com a fila vazia",
  cooldown: 5,
  requiredroles: [],
  alloweduserids: [],
  memberpermissions: ["MANAGE_GUILD"],
  run: async (client, message, args) => {
    const { member } = message;
    const reply = (color, title, description) => {
      const embed = new MessageEmbed().setColor(color).setFooter(ee.footertext, ee.footericon).setTitle(title);
      if (description) embed.setDescription(description);
      return message.reply({ embeds: [embed] });
    };

    if (!member) return reply(ee.wrongcolor, `${client.allEmojis.x} Este comando só funciona em servidores.`);
    // Comandos de barra não passam pela checagem de memberpermissions.
    if (!member.permissions.has("MANAGE_GUILD")) {
      return reply(ee.wrongcolor, `${client.allEmojis.x} Você precisa da permissão Gerenciar servidor.`);
    }

    const guildId = member.guild.id;
    const option = String(args[0] || "").toLowerCase();
    if (option && !ON.includes(option) && !OFF.includes(option)) {
      return reply(ee.wrongcolor, `${client.allEmojis.x} Use \`247 ligar\` ou \`247 desligar\`.`);
    }

    const enabled = option ? ON.includes(option) : !isStay247(client, guildId);
    const { left } = await setStay247(client, guildId, enabled);
    if (enabled) {
      return reply(ee.color, `${client.allEmojis.check_mark} Modo 24/7 ativado`,
        "Vou continuar no canal de voz mesmo com a fila vazia ou sem ninguém ouvindo. Para eu sair, use o comando de parar.");
    }
    return reply(ee.color, `${client.allEmojis.x} Modo 24/7 desativado`,
      left ? "Não havia nada tocando, então saí do canal." : "Volto a sair do canal quando a fila acabar.");
  }
};
