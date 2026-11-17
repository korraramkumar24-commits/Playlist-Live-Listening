const mongoose = require('mongoose');

const banSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    bannedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    room: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Room',
      default: null,
      index: true,
    },
    scope: {
      type: String,
      enum: ['room', 'global'],
      default: 'room',
      required: true,
      index: true,
    },
    reason: {
      type: String,
      required: [true, 'Ban reason is required'],
      trim: true,
    },
    expiresAt: {
      type: Date,
      default: null, // null indicates indefinite/permanent ban
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

// Compound indexes
banSchema.index({ user: 1, room: 1, isActive: 1 });
banSchema.index({ user: 1, scope: 1, isActive: 1 });

const Ban = mongoose.model('Ban', banSchema);

module.exports = Ban;
