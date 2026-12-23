const { Schema, model } = require("mongoose");

const RETENTION_SECONDS = 100 * 24 * 60 * 60;

// Um documento por dia, com quantos minutos cada componente esteve no ar.
const statusHistorySchema = new Schema({
  day: { type: String, required: true, unique: true },
  date: { type: Date, required: true },
  firstAt: { type: Date, required: true },
  minutes: {
    bot: { type: Number, default: 0 },
    discord: { type: Number, default: 0 },
    music: { type: Number, default: 0 },
    database: { type: Number, default: 0 },
  },
});

statusHistorySchema.index({ date: 1 }, { expireAfterSeconds: RETENTION_SECONDS });

module.exports = model("StatusHistory", statusHistorySchema, "status_history");
