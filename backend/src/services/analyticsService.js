const mongoose = require('mongoose');
const ListenSession = require('../models/ListenSession');
const DailyStats = require('../models/DailyStats');
const Room = require('../models/Room');
const ChatMessage = require('../models/ChatMessage');
const QueueItem = require('../models/QueueItem');
const Tip = require('../models/Tip');
const Track = require('../models/Track');
const ApiError = require('../utils/ApiError');
const { getPaginationOptions, formatPaginationMeta } = require('../utils/pagination');

const TOP_ROOMS_CACHE_TTL_MS = 60 * 1000;
let topRoomsCache = { expiresAt: 0, rooms: null };

const durationExpression = {
  $cond: [
    { $gt: [{ $ifNull: ['$durationSec', 0] }, 0] },
    '$durationSec',
    { $ifNull: ['$durationSeconds', 0] },
  ],
};

const rangeStart = (range) => {
  if (range === 'all') return null;
  const days = range === '7d' ? 7 : 30;
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
};

const dateMatch = (start) => (start ? { joinedAt: { $gte: start } } : {});

const getMyAnalytics = async (user, range = '30d') => {
  const start = rangeStart(range);
  const match = { user: user._id, ...dateMatch(start) };
  const [summaryRows, artists, genres, rooms] = await Promise.all([
    ListenSession.aggregate([
      { $match: match },
      {
        $group: {
          _id: null,
          listenTimeSec: {
            $sum: durationExpression,
          },
          sessionCount: { $sum: 1 },
          roomsJoined: { $addToSet: '$room' },
        },
      },
      {
        $project: {
          _id: 0,
          listenTimeSec: 1,
          sessionCount: 1,
          roomsJoined: { $size: '$roomsJoined' },
        },
      },
    ]),
    ListenSession.aggregate([
      { $match: { ...match, track: { $ne: null } } },
      {
        $lookup: {
          from: Track.collection.name,
          localField: 'track',
          foreignField: '_id',
          as: 'track',
        },
      },
      { $unwind: '$track' },
      {
        $group: {
          _id: '$track.artist',
          listenTimeSec: { $sum: durationExpression },
          plays: { $sum: 1 },
        },
      },
      { $sort: { listenTimeSec: -1 } },
      { $limit: 10 },
      { $project: { _id: 0, artist: '$_id', listenTimeSec: 1, plays: 1 } },
    ]),
    ListenSession.aggregate([
      { $match: { ...match, track: { $ne: null } } },
      {
        $lookup: {
          from: Track.collection.name,
          localField: 'track',
          foreignField: '_id',
          as: 'track',
        },
      },
      { $unwind: '$track' },
      {
        $group: {
          _id: '$track.genre',
          listenTimeSec: { $sum: durationExpression },
          plays: { $sum: 1 },
        },
      },
      { $sort: { listenTimeSec: -1, plays: -1 } },
      { $limit: 10 },
      { $project: { _id: 0, genre: '$_id', listenTimeSec: 1, plays: 1 } },
    ]),
    ListenSession.aggregate([
      { $match: match },
      {
        $group: {
          _id: '$room',
          listenTimeSec: { $sum: durationExpression },
          sessions: { $sum: 1 },
          lastJoinedAt: { $max: '$joinedAt' },
        },
      },
      { $sort: { lastJoinedAt: -1 } },
      {
        $lookup: {
          from: Room.collection.name,
          localField: '_id',
          foreignField: '_id',
          pipeline: [{ $project: { title: 1, name: 1, code: 1 } }],
          as: 'room',
        },
      },
      { $unwind: { path: '$room', preserveNullAndEmptyArrays: true } },
      { $project: { _id: 0, room: 1, listenTimeSec: 1, sessions: 1, lastJoinedAt: 1 } },
    ]),
  ]);
  const summary = summaryRows[0] || {};

  return {
    range,
    listenTimeSec: summary.listenTimeSec || 0,
    listenTimeHours: Number(((summary.listenTimeSec || 0) / 3600).toFixed(2)),
    sessionCount: summary.sessionCount || 0,
    roomsJoined: summary.roomsJoined || 0,
    topArtists: artists,
    topGenres: genres,
    rooms,
  };
};

const calculatePeakListeners = (sessions) => {
  const events = [];
  const now = Date.now();
  for (const session of sessions) {
    const start = new Date(session.startedAt || session.joinedAt).getTime();
    const end = new Date(session.endedAt || session.leftAt || now).getTime();
    if (!Number.isFinite(start) || end <= start) continue;
    events.push({ time: start, delta: 1, visitId: session.visitId || session._id.toString() });
    events.push({ time: end, delta: -1, visitId: session.visitId || session._id.toString() });
  }
  const byVisit = new Map();
  for (const event of events) {
    const interval = byVisit.get(event.visitId) || { start: event.time, end: event.time };
    interval.start = Math.min(interval.start, event.time);
    interval.end = Math.max(interval.end, event.time);
    byVisit.set(event.visitId, interval);
  }
  const visitEvents = [];
  for (const interval of byVisit.values()) {
    visitEvents.push({ time: interval.start, delta: 1 });
    visitEvents.push({ time: interval.end, delta: -1 });
  }
  visitEvents.sort((a, b) => a.time - b.time || a.delta - b.delta);
  let current = 0;
  let peak = 0;
  for (const event of visitEvents) {
    current += event.delta;
    peak = Math.max(peak, current);
  }
  return peak;
};

const getRoomAnalytics = async (roomId, user) => {
  if (!mongoose.isValidObjectId(roomId))
    throw ApiError.badRequest('roomId must be a valid room ID.');
  const room = await Room.findById(roomId).select('host title name');
  if (!room) throw ApiError.notFound('Room not found.');
  if (room.host.toString() !== user._id.toString() && user.role !== 'admin') {
    throw ApiError.forbidden('Only this room’s host can view room analytics.');
  }

  const [sessionSummaryRows, sessions, chatCount, topVotedTracks, tipSummaryRows] =
    await Promise.all([
      ListenSession.aggregate([
        { $match: { room: room._id } },
        {
          $group: {
            _id: null,
            avgListenDurationSec: { $avg: durationExpression },
            uniqueListeners: { $addToSet: '$user' },
            sessionCount: { $sum: 1 },
          },
        },
        {
          $project: {
            avgListenDurationSec: 1,
            uniqueListeners: { $size: '$uniqueListeners' },
            sessionCount: 1,
          },
        },
      ]),
      ListenSession.find({ room: room._id })
        .select('_id user visitId startedAt joinedAt endedAt leftAt')
        .lean(),
      ChatMessage.countDocuments({ room: room._id, isDeleted: false, type: 'user' }),
      QueueItem.aggregate([
        { $match: { room: room._id } },
        { $sort: { upvotes: -1, score: -1, voteCount: -1 } },
        { $limit: 10 },
        {
          $lookup: {
            from: Track.collection.name,
            localField: 'track',
            foreignField: '_id',
            as: 'track',
          },
        },
        { $unwind: '$track' },
        { $project: { track: 1, upvotes: 1, downvotes: 1, score: 1, voteCount: 1, status: 1 } },
      ]),
      Tip.aggregate([
        { $match: { room: room._id, status: 'succeeded' } },
        { $group: { _id: null, totalAmount: { $sum: '$amount' }, tipCount: { $sum: 1 } } },
        { $project: { _id: 0, totalAmount: 1, tipCount: 1 } },
      ]),
    ]);
  const sessionSummary = sessionSummaryRows[0] || {};
  const tipSummary = tipSummaryRows[0] || {};

  const listenerVisits = new Map();
  for (const session of sessions) {
    const key = session.user.toString();
    const visits = listenerVisits.get(key) || new Set();
    visits.add(session.visitId || session._id.toString());
    listenerVisits.set(key, visits);
  }
  const returningListeners = [...listenerVisits.values()].filter(
    (visits) => visits.size > 1
  ).length;
  const uniqueListeners = sessionSummary.uniqueListeners || 0;

  return {
    room: { id: room._id, title: room.title || room.name },
    peakListeners: calculatePeakListeners(sessions),
    avgListenDurationSec: Math.round(sessionSummary.avgListenDurationSec || 0),
    sessionCount: sessionSummary.sessionCount || 0,
    uniqueListeners,
    returningListeners,
    retentionRate: uniqueListeners ? Number((returningListeners / uniqueListeners).toFixed(4)) : 0,
    chatCount,
    topVotedTracks,
    tips: { totalAmountPaise: tipSummary.totalAmount || 0, tipCount: tipSummary.tipCount || 0 },
  };
};

const getTopRooms = async (query = {}) => {
  if (!topRoomsCache.rooms || topRoomsCache.expiresAt <= Date.now()) {
    const start = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const [rollups, recentSessions] = await Promise.all([
      DailyStats.aggregate([
        {
          $match: {
            scope: 'room',
            date: {
              $gte: new Date(
                Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate())
              ),
              $lt: new Date(
                Date.UTC(
                  new Date().getUTCFullYear(),
                  new Date().getUTCMonth(),
                  new Date().getUTCDate()
                )
              ),
            },
          },
        },
        {
          $group: {
            _id: '$scopeId',
            listenTimeSec: { $sum: '$listenTimeSec' },
            sessionCount: { $sum: '$sessionCount' },
            uniqueListeners: { $sum: '$uniqueListeners' },
          },
        },
        { $sort: { listenTimeSec: -1 } },
        { $limit: 100 },
      ]),
      ListenSession.aggregate([
        {
          $match: {
            joinedAt: {
              $gte: new Date(
                Date.UTC(
                  new Date().getUTCFullYear(),
                  new Date().getUTCMonth(),
                  new Date().getUTCDate()
                )
              ),
            },
          },
        },
        {
          $group: {
            _id: '$room',
            listenTimeSec: { $sum: durationExpression },
            sessionCount: { $sum: 1 },
            uniqueListeners: { $addToSet: '$user' },
          },
        },
      ]),
    ]);
    const merged = new Map();
    for (const row of rollups)
      merged.set(row._id, { ...row, uniqueListeners: row.uniqueListeners || 0 });
    for (const row of recentSessions) {
      const current = merged.get(row._id.toString()) || {
        _id: row._id.toString(),
        listenTimeSec: 0,
        sessionCount: 0,
        uniqueListeners: 0,
      };
      current.listenTimeSec += row.listenTimeSec;
      current.sessionCount += row.sessionCount;
      current.uniqueListeners += row.uniqueListeners.length;
      merged.set(row._id.toString(), current);
    }
    const roomIds = [...merged.keys()].map((id) => new mongoose.Types.ObjectId(id));
    const roomDetails = await Room.find({ _id: { $in: roomIds } })
      .select('title name code host')
      .populate('host', 'name username avatar')
      .lean();
    const roomById = new Map(roomDetails.map((room) => [room._id.toString(), room]));
    topRoomsCache.rooms = [...merged.values()]
      .map((metrics) => ({
        ...metrics,
        room: roomById.get(metrics._id.toString()) || null,
      }))
      .filter((item) => item.room)
      .sort((a, b) => b.listenTimeSec - a.listenTimeSec)
      .slice(0, 100);
    topRoomsCache.expiresAt = Date.now() + TOP_ROOMS_CACHE_TTL_MS;
  }
  const { page, limit, skip } = getPaginationOptions(query, { defaultLimit: 20, maxLimit: 100 });
  return {
    rooms: topRoomsCache.rooms.slice(skip, skip + limit),
    meta: formatPaginationMeta(topRoomsCache.rooms.length, page, limit),
  };
};

const getTopTracks = async (query = {}) => {
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const [mostPlayed, mostUpvoted] = await Promise.all([
    ListenSession.aggregate([
      { $match: { track: { $ne: null } } },
      {
        $group: { _id: '$track', plays: { $sum: 1 }, listenTimeSec: { $sum: durationExpression } },
      },
      { $sort: { plays: -1, listenTimeSec: -1 } },
      { $limit: limit },
      {
        $lookup: {
          from: Track.collection.name,
          localField: '_id',
          foreignField: '_id',
          as: 'track',
        },
      },
      { $unwind: '$track' },
      { $project: { _id: 0, track: 1, plays: 1, listenTimeSec: 1 } },
    ]),
    QueueItem.aggregate([
      {
        $group: {
          _id: '$track',
          upvotes: { $sum: '$upvotes' },
          downvotes: { $sum: '$downvotes' },
          score: { $sum: '$score' },
        },
      },
      { $sort: { upvotes: -1, score: -1 } },
      { $limit: limit },
      {
        $lookup: {
          from: Track.collection.name,
          localField: '_id',
          foreignField: '_id',
          as: 'track',
        },
      },
      { $unwind: '$track' },
      { $project: { _id: 0, track: 1, upvotes: 1, downvotes: 1, score: 1 } },
    ]),
  ]);
  return { mostPlayed, mostUpvoted };
};

const clearTopRoomsCache = () => {
  topRoomsCache = { expiresAt: 0, rooms: null };
};

module.exports = {
  getMyAnalytics,
  getRoomAnalytics,
  getTopRooms,
  getTopTracks,
  clearTopRoomsCache,
  durationExpression,
};
