const mongoose = require('mongoose');

const aiConversationSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    room: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Room',
      required: true,
      index: true,
    },
    model: {
      type: String,
      default: 'gemini-3.8-flash',
    },
    turns: [
      {
        role: {
          type: String,
          enum: ['user', 'model', 'system'],
          required: true,
        },
        content: {
          type: String,
          required: true,
        },
        timestamp: {
          type: Date,
          default: Date.now,
        },
      },
    ],
    currentMood: {
      type: String,
      default: 'upbeat',
      trim: true,
    },
    vibeTags: [
      {
        type: String,
        trim: true,
      },
    ],
    generatedPlaylists: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Playlist',
      },
    ],
    lastCommentary: {
      type: String,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

// Indexes
aiConversationSchema.index({ room: 1, updatedAt: -1 });
aiConversationSchema.index(
  { user: 1, room: 1 },
  { unique: true, partialFilterExpression: { user: { $type: 'objectId' } } }
);

const AiConversation = mongoose.model('AiConversation', aiConversationSchema);

module.exports = AiConversation;
