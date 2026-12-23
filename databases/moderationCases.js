const mongoose = require("mongoose");

const moderationCaseSchema = new mongoose.Schema({
  guildId: { type: String, required: true },
  number: { type: Number, required: true },
  type: { type: String, enum: ["warn", "mute", "kick", "ban"], required: true },
  userId: { type: String, required: true },
  userTag: { type: String, required: true },
  moderatorId: { type: String, required: true },
  moderatorTag: { type: String, required: true },
  reason: { type: String, default: "Sem motivo informado" },
  durationMs: { type: Number, default: null },
  revokedAt: { type: Date, default: null },
  revokedByTag: { type: String, default: null },
  // Ausente enquanto a pessoa não apelar. Cada caso aceita uma apelação.
  appeal: {
    type: new mongoose.Schema({
      status: { type: String, enum: ["pending", "accepted", "denied"], required: true },
      text: { type: String, required: true },
      ticketNumber: { type: Number, default: null },
      decidedByTag: { type: String, default: null }
    }, { _id: false, timestamps: true }),
    default: undefined
  }
}, {
  timestamps: true
});

moderationCaseSchema.index({ guildId: 1, number: 1 }, { unique: true });
moderationCaseSchema.index({ guildId: 1, userId: 1, number: -1 });

const counterSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  lastNumber: { type: Number, default: 0 }
});

module.exports = {
  ModerationCase: mongoose.models.ModerationCase
    || mongoose.model("ModerationCase", moderationCaseSchema, "moderation_cases"),
  ModerationCounter: mongoose.models.ModerationCounter
    || mongoose.model("ModerationCounter", counterSchema, "moderation_counters")
};
