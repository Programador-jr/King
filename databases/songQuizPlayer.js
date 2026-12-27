const mongoose = require("mongoose");

const counter = { type: Number, default: 0 };

/** Pontuação da música do dia de cada pessoa e a partida mais recente dela. */
const songQuizPlayerSchema = new mongoose.Schema({
  userId: { type: String, required: true, unique: true },
  points: { ...counter, index: true },
  games: counter,
  wins: counter,
  streak: counter,
  bestStreak: counter,
  lastDay: { type: String, default: null },
  daily: {
    day: { type: String, default: null },
    status: { type: String, enum: ["playing", "won", "lost"], default: "playing" },
    /** Palpites errados em ordem. Vazio quando a pessoa pulou. */
    tries: { type: [String], default: [] },
    points: counter,
  },
});

module.exports = mongoose.models.SongQuizPlayer || mongoose.model("SongQuizPlayer", songQuizPlayerSchema, "song_quiz_players");
