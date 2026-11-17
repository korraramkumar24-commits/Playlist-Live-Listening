const mongoose = require('mongoose');

const listenSessionSchema = new mongoose.Schema(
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
    track: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Track',
      default: null,
      index: true,
    },
    visitId: {
      type: String,
      default: '',
      index: true,
    },
    startedAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
    lastHeartbeatAt: {
      type: Date,
      default: Date.now,
    },
    endedAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
    durationSec: {
      type: Number,
      min: 0,
      default: 0,
    },
    joinedAt: {
      type: Date,
      default: Date.now,
    },
    leftAt: {
      type: Date,
      default: null,
    },
    durationSeconds: {
      type: Number,
      default: 0,
    },
    tracksHeardCount: {
      type: Number,
      default: 0,
    },
    deviceInfo: {
      type: String,
      default: '',
    },
    ipAddress: {
      type: String,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

// Indexes
listenSessionSchema.index({ room: 1, user: 1 });
listenSessionSchema.index({ room: 1, joinedAt: 1, leftAt: 1 });
listenSessionSchema.index({ room: 1, track: 1, durationSec: -1 });
listenSessionSchema.index({ user: 1, track: 1, joinedAt: -1 });
listenSessionSchema.index({ user: 1, joinedAt: -1 });
listenSessionSchema.index({ user: 1, room: 1, joinedAt: -1 });
listenSessionSchema.index({ user: 1, room: 1, track: 1, endedAt: 1, lastHeartbeatAt: -1 });
listenSessionSchema.index({ createdAt: -1 });

const ListenSession = mongoose.model('ListenSession', listenSessionSchema);

module.exports = ListenSession;
