const mongoose = require("mongoose");

/** Existe só para quem pediu para ser lembrado de votar. remindAt fica vazio até o próximo voto. */
const voteReminderSchema = new mongoose.Schema({
  userId: { type: String, required: true, unique: true },
  remindAt: { type: Date, default: null, index: true },
});

module.exports = mongoose.models.VoteReminder || mongoose.model("VoteReminder", voteReminderSchema, "vote_reminders");
