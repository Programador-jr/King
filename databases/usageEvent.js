const mongoose = require("mongoose");

/** Um registro por comando executado ou partida jogada. Some sozinho depois de 90 dias. */
const usageEventSchema = new mongoose.Schema({
  type: { type: String, enum: ["command", "game"], required: true },
  name: { type: String, required: true },
  source: { type: String, enum: ["slash", "prefix", "button", null], default: null },
  userId: { type: String, required: true },
  guildId: { type: String, default: null },
  createdAt: { type: Date, default: Date.now },
});

usageEventSchema.index({ type: 1, createdAt: -1 });
usageEventSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });

module.exports = mongoose.models.UsageEvent || mongoose.model("UsageEvent", usageEventSchema, "usage_events");
