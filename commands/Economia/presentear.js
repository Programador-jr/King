const { runGiftCommand } = require("../../handlers/giftCommand");

const usage = "presentear <@usuario> <quantia ou codigo>";

module.exports = {
  name: "presentear",
  category: "Economia",
  description: "Envia King Coins ou um item da loja global para outra pessoa.",
  aliases: ["presente", "gift"],
  usage,
  cooldown: 5,
  run: (client, message, args) => runGiftCommand(client, message, args, { usage })
};
