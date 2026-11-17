const cron = require('node-cron');
const ListenSession = require('../models/ListenSession');
const ChatMessage = require('../models/ChatMessage');
const Tip = require('../models/Tip');
const DailyStats = require('../models/DailyStats');
const analyticsService = require('./analyticsService');
const logger = require('../utils/logger');
const { durationExpression } = require('./analyticsService');

let dailyStatsTask = null;

const startOfUtcDay = (date) =>
  new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));

const runDailyRollup = async (forDate = new Date(Date.now() - 24 * 60 * 60 * 1000)) => {
  const date = startOfUtcDay(forDate);
  const endDate = new Date(date.getTime() + 24 * 60 * 60 * 1000);
  const sessionMatch = { joinedAt: { $gte: date, $lt: endDate } };

  const [userStats, roomStats, globalSessions, roomChats, globalChats, roomTips, globalTips] =
    await Promise.all([
      ListenSession.aggregate([
        { $match: sessionMatch },
        {
          $group: {
            _id: '$user',
            listenTimeSec: { $sum: durationExpression },
            sessionCount: { $sum: 1 },
          },
        },
      ]),
      ListenSession.aggregate([
        { $match: sessionMatch },
        {
          $group: {
            _id: '$room',
            listenTimeSec: { $sum: durationExpression },
            sessionCount: { $sum: 1 },
            listeners: { $addToSet: '$user' },
          },
        },
        { $addFields: { uniqueListeners: { $size: '$listeners' } } },
        { $project: { listeners: 0 } },
      ]),
      ListenSession.aggregate([
        { $match: sessionMatch },
        {
          $group: {
            _id: null,
            listenTimeSec: { $sum: durationExpression },
            sessionCount: { $sum: 1 },
            listeners: { $addToSet: '$user' },
          },
        },
        { $addFields: { uniqueListeners: { $size: '$listeners' } } },
        { $project: { listeners: 0 } },
      ]),
      ChatMessage.aggregate([
        { $match: { createdAt: { $gte: date, $lt: endDate }, type: 'user', isDeleted: false } },
        { $group: { _id: '$room', chatCount: { $sum: 1 } } },
      ]),
      ChatMessage.countDocuments({
        createdAt: { $gte: date, $lt: endDate },
        type: 'user',
        isDeleted: false,
      }),
      Tip.aggregate([
        { $match: { createdAt: { $gte: date, $lt: endDate }, status: 'succeeded' } },
        { $group: { _id: '$room', tipAmount: { $sum: '$amount' } } },
      ]),
      Tip.aggregate([
        { $match: { createdAt: { $gte: date, $lt: endDate }, status: 'succeeded' } },
        { $group: { _id: null, tipAmount: { $sum: '$amount' } } },
      ]),
    ]);

  const rooms = new Map(roomStats.map((row) => [row._id.toString(), row]));
  const chats = new Map(roomChats.map((row) => [row._id.toString(), row.chatCount]));
  const tips = new Map(roomTips.map((row) => [row._id.toString(), row.tipAmount]));
  const operations = [];
  const upsert = (scope, scopeId, metrics) =>
    operations.push({
      updateOne: {
        filter: { date, scope, scopeId },
        update: { $set: { date, scope, scopeId, ...metrics } },
        upsert: true,
      },
    });

  for (const row of userStats) {
    upsert('user', row._id.toString(), {
      listenTimeSec: row.listenTimeSec,
      sessionCount: row.sessionCount,
      uniqueListeners: 1,
    });
  }
  for (const [roomId, row] of rooms) {
    upsert('room', roomId, {
      listenTimeSec: row.listenTimeSec,
      sessionCount: row.sessionCount,
      uniqueListeners: row.uniqueListeners,
      chatCount: chats.get(roomId) || 0,
      tipAmount: tips.get(roomId) || 0,
    });
  }
  for (const [roomId, chatCount] of chats) {
    if (!rooms.has(roomId)) {
      upsert('room', roomId, {
        chatCount,
        listenTimeSec: 0,
        sessionCount: 0,
        uniqueListeners: 0,
        tipAmount: tips.get(roomId) || 0,
      });
    }
  }
  for (const [roomId, tipAmount] of tips) {
    if (!rooms.has(roomId) && !chats.has(roomId)) {
      upsert('room', roomId, {
        tipAmount,
        listenTimeSec: 0,
        sessionCount: 0,
        uniqueListeners: 0,
        chatCount: 0,
      });
    }
  }

  const global = {
    ...(globalSessions[0] || { listenTimeSec: 0, sessionCount: 0, uniqueListeners: 0 }),
    chatCount: globalChats,
    tipAmount: globalTips[0]?.tipAmount || 0,
  };
  delete global._id;
  upsert('global', 'global', global);
  if (operations.length) await DailyStats.bulkWrite(operations, { ordered: false });
  analyticsService.clearTopRoomsCache();
  return { date, userCount: userStats.length, roomCount: rooms.size };
};

const startDailyRollups = () => {
  if (dailyStatsTask) return;
  dailyStatsTask = cron.schedule(
    '5 0 * * *',
    async () => {
      try {
        const result = await runDailyRollup(new Date(Date.now() - 24 * 60 * 60 * 1000));
        logger.info(`Daily analytics rollup completed for ${result.date.toISOString()}`);
      } catch (error) {
        logger.error(`Daily analytics rollup failed: ${error.message}`);
      }
    },
    { timezone: 'UTC' }
  );
};

const stopDailyRollups = () => {
  if (!dailyStatsTask) return;
  dailyStatsTask.stop();
  dailyStatsTask = null;
};

module.exports = { runDailyRollup, startDailyRollups, stopDailyRollups };
