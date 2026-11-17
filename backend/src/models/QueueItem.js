const mongoose = require('mongoose');

const queueItemSchema = new mongoose.Schema(
  {
    room: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Room',
      required: true,
      index: true,
    },
    track: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Track',
      required: true,
      index: true,
    },
    addedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    order: {
      type: Number,
      default: 0,
    },
    voteCount: {
      type: Number,
      default: 0,
      index: true,
    },
    upvotes: {
      type: Number,
      default: 0,
    },
    downvotes: {
      type: Number,
      default: 0,
    },
    score: {
      type: Number,
      default: 0,
      index: true,
    },
    isPinned: {
      type: Boolean,
      default: false,
      index: true,
    },
    status: {
      type: String,
      enum: ['queued', 'playing', 'played', 'skipped'],
      default: 'queued',
      index: true,
    },
    playedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// Compound indexes for sorting and room queue queries
queueItemSchema.index({ room: 1, status: 1, isPinned: -1, score: -1, createdAt: 1 });
queueItemSchema.index({ room: 1, status: 1, voteCount: -1, order: 1 });
queueItemSchema.index({ room: 1, track: 1 });

const QueueItem = mongoose.model('QueueItem', queueItemSchema);

module.exports = QueueItem;
