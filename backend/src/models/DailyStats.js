const mongoose = require('mongoose');

const dailyStatsSchema = new mongoose.Schema(
  {
    date: {
      type: Date,
      required: true,
    },
    scope: {
      type: String,
      enum: ['user', 'room', 'global'],
      required: true,
    },
    scopeId: {
      type: String,
      required: true,
    },
    listenTimeSec: {
      type: Number,
      min: 0,
      default: 0,
    },
    sessionCount: {
      type: Number,
      min: 0,
      default: 0,
    },
    uniqueListeners: {
      type: Number,
      min: 0,
      default: 0,
    },
    chatCount: {
      type: Number,
      min: 0,
      default: 0,
    },
    tipAmount: {
      type: Number,
      min: 0,
      default: 0,
    },
  },
  { timestamps: true }
);

dailyStatsSchema.index({ date: -1, scope: 1, scopeId: 1 }, { unique: true });
dailyStatsSchema.index({ scope: 1, date: -1, listenTimeSec: -1 });

module.exports = mongoose.model('DailyStats', dailyStatsSchema);
