const mongoose = require('mongoose');

const voteSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ['queue_vote', 'queue_upvote', 'queue_downvote', 'skip_vote'],
      default: 'queue_vote',
      index: true,
    },
    room: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Room',
      required: true,
      index: true,
    },
    queueItem: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'QueueItem',
      default: null,
      index: true,
    },
    item: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'QueueItem',
      default: null,
      index: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    value: {
      type: Number,
      enum: [1, -1],
      default: 1,
    },
  },
  {
    timestamps: true,
  }
);

// Pre-save hook to synchronize item and queueItem references
voteSchema.pre('save', function (next) {
  if (this.queueItem && !this.item) {
    this.item = this.queueItem;
  } else if (this.item && !this.queueItem) {
    this.queueItem = this.item;
  }
  next();
});

// Prevent duplicate votes per user per item in a room (unique index)
voteSchema.index({ room: 1, item: 1, user: 1 }, { unique: true, sparse: true });
voteSchema.index({ room: 1, queueItem: 1, user: 1 }, { unique: true, sparse: true });
voteSchema.index({ room: 1, user: 1, type: 1 });

const Vote = mongoose.model('Vote', voteSchema);

module.exports = Vote;
