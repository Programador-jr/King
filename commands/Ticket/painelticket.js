const { publishBasicPanel } = require("../../handlers/basicTicketPanel");

module.exports = {
    name: "painelticket",
    category: "Ticket",
    usage: "painelticket",
    aliases: ["painel"],
    cooldown: 10,
    description: "Cria um painel de tickets",
    memberpermissions: ["MANAGE_GUILD"],
    run: async (client, message, args) => {
        try {
            // No slash, message.channel.send responde à interação em vez de escrever no canal.
            await publishBasicPanel(client, message.guild, message.interaction?.channel || message.channel);
            message.reply({ content: "✅ Painel de tickets criado com sucesso!", flags: 64 });

        } catch (e) {
            console.log(String(e.stack).bgRed);
            message.reply({ content: "❌ Ocorreu um erro ao criar o painel.", flags: 64 });
        }
    }
};
