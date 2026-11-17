const mongoose = require('mongoose');

const playlistItemSchema = new mongoose.Schema(
  {
    track: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Track',
      required: true,
    },
    addedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    addedAt: {
      type: Date,
      default: Date.now,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: [200, 'Track notes cannot exceed 200 characters'],
    },
    order: {
      type: Number,
      default: 0,
    },
  },
  { _id: true }
);

const collaboratorSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    role: {
      type: String,
      enum: ['editor', 'viewer'],
      default: 'editor',
    },
    addedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const playlistSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Playlist name is required'],
      trim: true,
      maxlength: [100, 'Playlist name cannot exceed 100 characters'],
    },
    description: {
      type: String,
      trim: true,
      maxlength: [500, 'Description cannot exceed 500 characters'],
      default: '',
    },
    isPublic: {
      type: Boolean,
      default: true,
    },
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Playlist owner is required'],
    },
    collaborators: [collaboratorSchema],
    savedBy: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
    tracks: [playlistItemSchema],
    coverUrl: {
      type: String,
      default: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=500',
    },
    tags: [
      {
        type: String,
        trim: true,
      },
    ],
    totalDurationMs: {
      type: Number,
      default: 0,
    },
    isAiGenerated: {
      type: Boolean,
      default: false,
    },
    aiPrompt: {
      type: String,
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

// Indexes
playlistSchema.index({ owner: 1 });
playlistSchema.index({ isPublic: 1 });
playlistSchema.index({ 'collaborators.user': 1 });
playlistSchema.index({ savedBy: 1, updatedAt: -1 });
playlistSchema.index({ createdAt: -1 });

const Playlist = mongoose.model('Playlist', playlistSchema);

module.exports = Playlist;
