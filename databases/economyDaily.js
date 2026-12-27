const mongoose = require("mongoose");

const counter = { type: Number, default: 0 };

/** Um documento por pessoa e dia: a virada do dia zera tudo sem nenhuma rotina. */
const economyDailySchema = new mongoose.Schema({
  userId: { type: String, required: true },
  day: { type: String, required: true },
  dailyClaims: counter,
  casinoRounds: counter,
  extraRounds: counter,
  casinoWins: counter,
  casinoProfit: counter,
  blackjackRounds: counter,
  songs: counter,
  musicMinutes: counter,
  votes: counter,
  guesses: counter,
  claimedQuests: { type: [String], default: [] },
  expiresAt: { type: Date, required: true }
});

economyDailySchema.index({ userId: 1, day: 1 }, { unique: true });
economyDailySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.models.EconomyDaily
  || mongoose.model("EconomyDaily", economyDailySchema, "economy_daily");
