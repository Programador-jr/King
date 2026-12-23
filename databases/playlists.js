const mongoose = require("mongoose");

const trackSchema = new mongoose.Schema({
  encoded: { type: String, required: true },
  identifier: { type: String, default: null },
  title: { type: String, default: "Sem título" },
  author: { type: String, default: "" },
  uri: { type: String, default: "" },
  artworkUrl: { type: String, default: null },
  sourceName: { type: String, default: null },
  duration: { type: Number, default: 0 },
  isSeekable: { type: Boolean, default: true },
  isStream: { type: Boolean, default: false }
});

const playlistSchema = new mongoose.Schema({
  ownerType: { type: String, enum: ["user", "guild"], required: true },
  ownerId: { type: String, required: true },
  name: { type: String, required: true },
  // Nome normalizado, para "Rock" e "rock" serem a mesma playlist.
  nameKey: { type: String, required: true },
  createdBy: { type: String, required: true },
  tracks: { type: [trackSchema], default: [] }
}, {
  timestamps: true
});

playlistSchema.index({ ownerType: 1, ownerId: 1, nameKey: 1 }, { unique: true });

module.exports = mongoose.models.Playlist || mongoose.model("Playlist", playlistSchema, "playlists");
