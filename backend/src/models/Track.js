const mongoose = require('mongoose');

const trackSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'Track title is required'],
      trim: true,
      maxlength: [150, 'Title cannot exceed 150 characters'],
    },
    artist: {
      type: String,
      required: [true, 'Artist name is required'],
      trim: true,
      maxlength: [150, 'Artist cannot exceed 150 characters'],
    },
    album: {
      type: String,
      trim: true,
      default: 'Single',
      maxlength: [150, 'Album cannot exceed 150 characters'],
    },
    durationMs: {
      type: Number,
      required: [true, 'Track duration in milliseconds is required'],
      min: [1000, 'Track duration must be at least 1 second'],
    },
    uri: {
      type: String,
      required: [true, 'Track audio URI or stream reference is required'],
      trim: true,
      index: true,
    },
    externalId: {
      type: String,
      trim: true,
      index: true,
    },
    provider: {
      type: String,
      enum: ['spotify', 'itunes', 'apple', 'youtube', 'custom'],
      default: 'spotify',
      index: true,
    },
    coverUrl: {
      type: String,
      default: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=300',
    },
    genre: {
      type: String,
      trim: true,
      default: 'Pop',
    },
    bpm: {
      type: Number,
      min: 40,
      max: 260,
    },
    energy: {
      type: Number,
      min: 0,
      max: 1,
      default: 0.7,
    },
    previewUrl: {
      type: String,
      default: null,
    },
    cachedAt: {
      type: Date,
      default: Date.now,
    },
    cacheExpiresAt: {
      type: Date,
      default: undefined,
    },
    addedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  {
    timestamps: true,
  }
);

// Indexes
trackSchema.index({ title: 'text', artist: 'text', album: 'text', genre: 'text' });
trackSchema.index({ artist: 1, title: 1 });
trackSchema.index({ genre: 1 });
trackSchema.index(
  { provider: 1, externalId: 1 },
  { unique: true, partialFilterExpression: { externalId: { $type: 'string' } } }
);
trackSchema.index({ cacheExpiresAt: 1 }, { expireAfterSeconds: 0 });
trackSchema.index({ createdAt: -1 });

const Track = mongoose.model('Track', trackSchema);

module.exports = Track;
