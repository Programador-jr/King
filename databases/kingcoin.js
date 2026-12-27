const mongoose = require("mongoose");

const userCoinsSchema = new mongoose.Schema({
  userId: {
    type: String,
    required: true,
    unique: true
  },
  coins: {
    type: Number,
    default: 0
  },
  lastDaily: {
    type: Date,
    default: null
  },
  totalEarned: {
    type: Number,
    default: 0
  },
  // Contadores que liberam as conquistas de botconfig/economy.json.
  stats: {
    blackjackWins: { type: Number, default: 0 },
    casinoWins: { type: Number, default: 0 },
    dailyStreak: { type: Number, default: 0 },
    // Partidas dos jogos sem aposta. As do cassino ficam em casino_history.
    games: {
      adivinhe: { type: Number, default: 0 },
      caraoucoroa: { type: Number, default: 0 },
      jogodavelha: { type: Number, default: 0 },
      ppt: { type: Number, default: 0 }
    },
    musicMinutes: { type: Number, default: 0 },
    purchases: { type: Number, default: 0 },
    quests: { type: Number, default: 0 },
    songs: { type: Number, default: 0 }
  },
  // Itens equipados: { number, name, emoji, icon, image }.
  title: { type: Object, default: null },
  badge: { type: Object, default: null },
  banner: { type: Object, default: null },
  // Cada proteção cobre um dia sem resgatar a recompensa diária.
  streakShields: { type: Number, default: 0 },
  // Últimas pessoas presenteadas, da mais recente para a mais antiga. Pode repetir.
  recentGifts: { type: [String], default: undefined },
  achievements: {
    type: [String],
    default: []
  }
}, {
  timestamps: true
});

userCoinsSchema.index({ coins: -1 });

userCoinsSchema.statics.findOneOrCreate = async function(userId) {
  let user = await this.findOne({ userId });
  if (!user) {
    user = await this.create({ userId, coins: 0 });
  }
  return user;
};

module.exports = mongoose.model("UserCoins", userCoinsSchema, "user_coins");