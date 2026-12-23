const mongoose = require("mongoose");

const voteRewardSchema = new mongoose.Schema({
  userId: {
    type: String,
    required: false
  },
  // ID do voto no Top.gg: reenvios repetem o mesmo ID. A API legada (v0) nao envia.
  voteId: {
    type: String
  },
  votedAt: {
    type: Date,
    required: true
  },
  isWeekend: {
    type: Boolean,
    default: false
  },
  rewardGiven: {
    type: Number,
    default: 500
  },
  botId: {
    type: String,
    default: null
  }
}, {
  timestamps: true
});

voteRewardSchema.index({ userId: 1, votedAt: -1 });
voteRewardSchema.index({ voteId: 1 }, { unique: true, partialFilterExpression: { voteId: { $type: "string" } } });

module.exports = mongoose.model("VoteReward", voteRewardSchema, "vote_rewards");