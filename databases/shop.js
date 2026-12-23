const mongoose = require("mongoose");

const shopItemSchema = new mongoose.Schema({
  guildId: { type: String, required: true },
  number: { type: Number, required: true },
  name: { type: String, required: true },
  description: { type: String, default: "" },
  price: { type: Number, required: true, min: 1 },
  // Cargos: quem cadastrou recebe as moedas.
  roleId: { type: String, default: null },
  sellerId: { type: String, default: null },
  // Itens globais: tipo e o que ele entrega (veja handlers/globalShop.js).
  kind: { type: String, default: null },
  emoji: { type: String, default: null },
  icon: { type: String, default: null },
  image: { type: String, default: null },
  amount: { type: Number, default: null },
  // null = pela faixa de preço.
  rarity: { type: String, default: null },
  // null = sem limite de unidades.
  stock: { type: Number, default: null }
}, {
  timestamps: true
});

shopItemSchema.index({ guildId: 1, number: 1 }, { unique: true });

const shopPurchaseSchema = new mongoose.Schema({
  guildId: { type: String, required: true },
  userId: { type: String, required: true },
  itemNumber: { type: Number, required: true },
  name: { type: String, required: true },
  price: { type: Number, required: true },
  roleId: { type: String, default: null },
  sellerId: { type: String, default: null },
  kind: { type: String, default: null },
  emoji: { type: String, default: null },
  icon: { type: String, default: null },
  image: { type: String, default: null },
  // Quem pagou, quando o item foi um presente.
  giftedBy: { type: String, default: null }
}, {
  timestamps: true
});

shopPurchaseSchema.index({ guildId: 1, userId: 1, createdAt: -1 });

module.exports = {
  ShopItem: mongoose.models.ShopItem || mongoose.model("ShopItem", shopItemSchema, "shop_items"),
  ShopPurchase: mongoose.models.ShopPurchase || mongoose.model("ShopPurchase", shopPurchaseSchema, "shop_purchases")
};
