const { runGiftCommand } = require("../../handlers/giftCommand");

const usage = "pay <@usuario> <quantia>";

module.exports = {
  name: "pay",
  category: "Economia",
  description: "Transfira King Coins para outro usuário.",
  aliases: ["transferir", "give", "enviar", "transfer"],
  usage,
  run: (client, message, args) => runGiftCommand(client, message, args, { usage, onlyCoins: true })
};
