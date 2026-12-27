const mongoose = require("mongoose");

/** A música sorteada de cada dia. Fica no banco porque uma ordem fixa no código entregaria a resposta. */
const songQuizDaySchema = new mongoose.Schema({
  day: { type: String, required: true, unique: true },
  number: { type: Number, required: true },
  title: { type: String, required: true },
  artist: { type: String, required: true },
});

module.exports = mongoose.models.SongQuizDay || mongoose.model("SongQuizDay", songQuizDaySchema, "song_quiz_days");
