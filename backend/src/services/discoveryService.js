const mongoose = require('mongoose');
const Room = require('../models/Room');
const User = require('../models/User');
const RoomParticipant = require('../models/RoomParticipant');
const ListenSession = require('../models/ListenSession');
const ApiError = require('../utils/ApiError');
const { getPaginationOptions, formatPaginationMeta } = require('../utils/pagination');

const trendingCache = { expiresAt: 0, rooms: null };
const TRENDING_CACHE_TTL_MS = 60 * 1000;
const LIVE_PUBLIC_FILTER = {
  isActive: true,
  isPublic: { $ne: false },
  isPrivate: { $ne: true },
};

const addLiveMetricsStages = (since) => [
  {
    $lookup: {
      from: RoomParticipant.collection.name,
      let: { roomId: '$_id' },
      pipeline: [
        {
          $match: {
            $expr: { $and: [{ $eq: ['$room', '$$roomId'] }, { $eq: ['$isActive', true] }] },
          },
        },
        { $count: 'count' },
      ],
      as: 'activeParticipantMetrics',
    },
  },
  {
    $addFields: {
      participantCount: {
        $ifNull: [{ $arrayElemAt: ['$activeParticipantMetrics.count', 0] }, 0],
      },
    },
  },
  ...(since
    ? [
        {
          $lookup: {
            from: 'chatmessages',
            let: { roomId: '$_id' },
            pipeline: [
              {
                $match: {
                  $expr: {
                    $and: [
                      { $eq: ['$room', '$$roomId'] },
                      { $gte: ['$createdAt', since] },
                      { $eq: ['$isDeleted', false] },
                      { $eq: ['$type', 'user'] },
                    ],
                  },
                },
              },
              { $count: 'count' },
            ],
            as: 'chatMetrics',
          },
        },
        {
          $lookup: {
            from: 'tips',
            let: { roomId: '$_id' },
            pipeline: [
              {
                $match: {
                  $expr: {
                    $and: [
                      { $eq: ['$room', '$$roomId'] },
                      { $gte: ['$createdAt', since] },
                      { $eq: ['$status', 'succeeded'] },
                    ],
                  },
                },
              },
              { $group: { _id: null, totalAmount: { $sum: '$amount' }, count: { $sum: 1 } } },
            ],
            as: 'tipMetrics',
          },
        },
        {
          $addFields: {
            chatVelocity: {
              $ifNull: [{ $arrayElemAt: ['$chatMetrics.count', 0] }, 0],
            },
            tipAmountCents: {
              $ifNull: [{ $arrayElemAt: ['$tipMetrics.totalAmount', 0] }, 0],
            },
            tipCount: {
              $ifNull: [{ $arrayElemAt: ['$tipMetrics.count', 0] }, 0],
            },
            ageMinutes: {
              $max: [
                0,
                {
                  $divide: [{ $subtract: ['$$NOW', '$createdAt'] }, 60000],
                },
              ],
            },
          },
        },
        {
          $addFields: {
            trendingScore: {
              $multiply: [
                {
                  $add: [
                    { $multiply: ['$participantCount', 3] },
                    { $multiply: ['$chatVelocity', 1.5] },
                    { $multiply: [{ $divide: ['$tipAmountCents', 100] }, 2] },
                  ],
                },
                { $divide: [1, { $add: [1, { $divide: ['$ageMinutes', 60] }] }] },
              ],
            },
          },
        },
      ]
    : []),
];

const addRoomDetailsStages = () => [
  {
    $lookup: {
      from: User.collection.name,
      localField: 'host',
      foreignField: '_id',
      pipeline: [{ $project: { name: 1, username: 1, avatar: 1 } }],
      as: 'host',
    },
  },
  { $unwind: { path: '$host', preserveNullAndEmptyArrays: true } },
  {
    $lookup: {
      from: 'tracks',
      localField: 'playbackState.currentTrack',
      foreignField: '_id',
      pipeline: [{ $project: { title: 1, artist: 1, coverUrl: 1, durationMs: 1, provider: 1 } }],
      as: 'currentTrack',
    },
  },
  { $unwind: { path: '$currentTrack', preserveNullAndEmptyArrays: true } },
  {
    $project: {
      title: { $ifNull: ['$title', '$name'] },
      name: 1,
      description: 1,
      type: 1,
      genres: 1,
      tags: 1,
      language: 1,
      host: 1,
      participantCount: 1,
      currentTrack: 1,
      isPlaying: '$playbackState.isPlaying',
      createdAt: 1,
      trendingScore: 1,
      chatVelocity: 1,
      tipAmountCents: 1,
      tipCount: 1,
      recommendationScore: 1,
    },
  },
];

const listRooms = async (query = {}) => {
  const { page, limit, skip } = getPaginationOptions(query, {
    defaultLimit: 20,
    maxLimit: 100,
  });
  const match = { ...LIVE_PUBLIC_FILTER };
  if (query.genre) {
    match.$or = [
      { genres: { $regex: `^${escapeRegex(query.genre)}$`, $options: 'i' } },
      { tags: { $regex: `^${escapeRegex(query.genre)}$`, $options: 'i' } },
    ];
  }
  if (query.type) match.type = query.type;
  if (query.language) match.language = query.language.toLowerCase();

  const stages = [
    { $match: match },
    ...addLiveMetricsStages(),
    { $match: { participantCount: { $gte: Number(query.minListeners) || 0 } } },
    ...(query.sort === 'listeners'
      ? [{ $sort: { participantCount: -1, createdAt: -1 } }]
      : [{ $sort: { createdAt: -1 } }]),
    ...addRoomDetailsStages(),
    {
      $facet: {
        rooms: [{ $skip: skip }, { $limit: limit }],
        total: [{ $count: 'count' }],
      },
    },
  ];
  const [result = { rooms: [], total: [] }] = await Room.aggregate(stages);
  const totalCount = result.total[0]?.count || 0;
  return {
    rooms: result.rooms,
    meta: formatPaginationMeta(totalCount, page, limit),
  };
};

const getTrendingRooms = async (query = {}) => {
  if (!trendingCache.rooms || trendingCache.expiresAt <= Date.now()) {
    const since = new Date(Date.now() - 60 * 60 * 1000);
    const rooms = await Room.aggregate([
      { $match: LIVE_PUBLIC_FILTER },
      ...addLiveMetricsStages(since),
      { $sort: { trendingScore: -1, createdAt: -1 } },
      { $limit: 100 },
      ...addRoomDetailsStages(),
    ]);
    trendingCache.rooms = rooms;
    trendingCache.expiresAt = Date.now() + TRENDING_CACHE_TTL_MS;
  }

  const { page, limit, skip } = getPaginationOptions(query, {
    defaultLimit: 20,
    maxLimit: 100,
  });
  const rooms = trendingCache.rooms.slice(skip, skip + limit);
  return {
    rooms,
    meta: formatPaginationMeta(trendingCache.rooms.length, page, limit),
  };
};

const searchRooms = async (query = {}) => {
  const { page, limit, skip } = getPaginationOptions(query, {
    defaultLimit: 20,
    maxLimit: 100,
  });
  const search = query.q.trim();
  const hostUsers = await User.find({
    username: { $regex: `^${escapeRegex(search)}`, $options: 'i' },
  })
    .select('_id')
    .limit(50)
    .lean();
  const searchConditions = [{ $text: { $search: search } }];
  if (hostUsers.length) searchConditions.push({ host: { $in: hostUsers.map((user) => user._id) } });

  const stages = [
    { $match: { ...LIVE_PUBLIC_FILTER, $or: searchConditions } },
    ...addLiveMetricsStages(),
    { $addFields: { textScore: { $meta: 'textScore' } } },
    { $sort: { textScore: -1, createdAt: -1 } },
    ...addRoomDetailsStages(),
    {
      $facet: {
        rooms: [{ $skip: skip }, { $limit: limit }],
        total: [{ $count: 'count' }],
      },
    },
  ];
  const [result = { rooms: [], total: [] }] = await Room.aggregate(stages);
  const totalCount = result.total[0]?.count || 0;
  return {
    rooms: result.rooms,
    meta: formatPaginationMeta(totalCount, page, limit),
  };
};

const getGenres = async () => {
  return Room.aggregate([
    { $match: LIVE_PUBLIC_FILTER },
    {
      $project: {
        labels: {
          $setUnion: [{ $ifNull: ['$genres', []] }, { $ifNull: ['$tags', []] }],
        },
      },
    },
    { $unwind: '$labels' },
    { $match: { labels: { $type: 'string', $ne: '' } } },
    {
      $group: {
        _id: { $toLower: { $trim: { input: '$labels' } } },
        roomIds: { $addToSet: '$_id' },
      },
    },
    { $project: { _id: 0, genre: '$_id', liveRoomCount: { $size: '$roomIds' } } },
    { $sort: { liveRoomCount: -1, genre: 1 } },
  ]);
};

const joinByCode = async (inviteCode, user) => {
  const code = inviteCode.trim().toUpperCase();
  const room = await Room.findOne({
    isActive: true,
    $or: [{ code }, { inviteCode: code }],
  })
    .select('_id code inviteCode')
    .lean();
  if (!room) throw ApiError.notFound('No live room matches this invite code.');
  return require('./roomService').joinRoom(room.code, undefined, user, code);
};

const getRecommendedRooms = async (user, query = {}) => {
  const [userProfile, listenedGenres] = await Promise.all([
    User.findById(user._id).select('preferences.favoriteGenres').lean(),
    ListenSession.aggregate([
      { $match: { user: new mongoose.Types.ObjectId(user._id) } },
      { $sort: { joinedAt: -1 } },
      { $limit: 100 },
      {
        $lookup: {
          from: Room.collection.name,
          localField: 'room',
          foreignField: '_id',
          as: 'room',
        },
      },
      { $unwind: '$room' },
      { $unwind: { path: '$room.genres', preserveNullAndEmptyArrays: false } },
      { $group: { _id: '$room.genres', listens: { $sum: 1 } } },
      { $sort: { listens: -1 } },
      { $limit: 10 },
    ]),
  ]);
  const genres = [
    ...new Set([
      ...(userProfile?.preferences?.favoriteGenres || []),
      ...listenedGenres.map((entry) => entry._id),
    ]),
  ];

  const { page, limit, skip } = getPaginationOptions(query, {
    defaultLimit: 20,
    maxLimit: 100,
  });
  const match = { ...LIVE_PUBLIC_FILTER };
  if (genres.length) {
    match.$or = [{ genres: { $in: genres } }, { tags: { $in: genres } }];
  }
  const stages = [
    { $match: match },
    ...addLiveMetricsStages(),
    {
      $addFields: {
        recommendationScore: {
          $size: {
            $setIntersection: [
              { $setUnion: [{ $ifNull: ['$genres', []] }, { $ifNull: ['$tags', []] }] },
              genres,
            ],
          },
        },
      },
    },
    { $sort: { recommendationScore: -1, participantCount: -1, createdAt: -1 } },
    ...addRoomDetailsStages(),
    {
      $facet: {
        rooms: [{ $skip: skip }, { $limit: limit }],
        total: [{ $count: 'count' }],
      },
    },
  ];
  const [result = { rooms: [], total: [] }] = await Room.aggregate(stages);
  const totalCount = result.total[0]?.count || 0;
  return {
    rooms: result.rooms,
    basedOnGenres: genres,
    meta: formatPaginationMeta(totalCount, page, limit),
  };
};

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const clearTrendingCache = () => {
  trendingCache.rooms = null;
  trendingCache.expiresAt = 0;
};

module.exports = {
  listRooms,
  getTrendingRooms,
  searchRooms,
  getGenres,
  joinByCode,
  getRecommendedRooms,
  clearTrendingCache,
};
