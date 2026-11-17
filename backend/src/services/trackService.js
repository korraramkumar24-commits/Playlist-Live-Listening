const Track = require('../models/Track');
const ApiError = require('../utils/ApiError');
const { getPaginationOptions, formatPaginationMeta } = require('../utils/pagination');

/**
 * Create a new track
 * @param {object} trackData
 * @param {string} userId
 */
const createTrack = async (trackData, userId) => {
  const track = await Track.create({
    ...trackData,
    addedBy: userId,
  });
  return track;
};

/**
 * Search tracks with filters and pagination
 * @param {object} query - req.query
 */
const searchTracks = async (query) => {
  const { page, limit, skip, sort } = getPaginationOptions(query, {
    defaultSort: { createdAt: -1 },
  });

  const filter = {};

  if (query.search) {
    filter.$or = [
      { title: { $regex: query.search, $options: 'i' } },
      { artist: { $regex: query.search, $options: 'i' } },
      { album: { $regex: query.search, $options: 'i' } },
    ];
  }

  if (query.genre) {
    filter.genre = { $regex: `^${query.genre}$`, $options: 'i' };
  }

  const [tracks, totalCount] = await Promise.all([
    Track.find(filter)
      .populate('addedBy', 'name username avatar')
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .lean(),
    Track.countDocuments(filter),
  ]);

  const meta = formatPaginationMeta(totalCount, page, limit);
  return { tracks, meta };
};

/**
 * Get track by ID
 * @param {string} trackId
 */
const getTrackById = async (trackId) => {
  const track = await Track.findById(trackId).populate('addedBy', 'name username avatar').lean();
  if (!track) {
    throw ApiError.notFound('Track not found.');
  }
  return track;
};

const retainTrack = async (track) => {
  if (track.cacheExpiresAt) {
    track.cacheExpiresAt = undefined;
    await track.save({ validateModifiedOnly: true });
  }
  return track;
};

/**
 * Delete track by ID (Creator or Admin only)
 * @param {string} trackId
 * @param {object} user - Authenticated user
 */
const deleteTrack = async (trackId, user) => {
  const track = await Track.findById(trackId);
  if (!track) {
    throw ApiError.notFound('Track not found.');
  }

  const isCreator = track.addedBy && track.addedBy.toString() === user._id.toString();
  const isAdmin = user.role === 'admin';

  if (!isCreator && !isAdmin) {
    throw ApiError.forbidden('Only the track uploader or an admin can delete this track.');
  }

  await Track.findByIdAndDelete(trackId);
  return { message: 'Track deleted successfully.' };
};

/**
 * Seed realistic default catalog tracks if collection is empty
 * @param {string} userId
 */
const seedSampleTracks = async (userId) => {
  const existingCount = await Track.countDocuments();
  if (existingCount > 0) {
    return {
      message: `Track catalog already populated with ${existingCount} tracks.`,
      count: existingCount,
    };
  }

  const defaultCatalog = [
    {
      title: 'Blinding Lights',
      artist: 'The Weeknd',
      album: 'After Hours',
      durationMs: 200040,
      uri: 'spotify:track:0VjIjW4GlUZAMYd2vXMi3b',
      coverUrl: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=400',
      genre: 'Synthwave',
      bpm: 171,
      energy: 0.9,
    },
    {
      title: 'Levitating',
      artist: 'Dua Lipa',
      album: 'Future Nostalgia',
      durationMs: 203807,
      uri: 'spotify:track:463CkQjx2Zk1yXoBu12q9i',
      coverUrl: 'https://images.unsplash.com/photo-1492684223066-81342ee5ff30?w=400',
      genre: 'Disco Pop',
      bpm: 103,
      energy: 0.85,
    },
    {
      title: 'Get Lucky',
      artist: 'Daft Punk ft. Pharrell Williams',
      album: 'Random Access Memories',
      durationMs: 248413,
      uri: 'spotify:track:2Foc5Q5nqNiosCNqttzNZB',
      coverUrl: 'https://images.unsplash.com/photo-1501386761578-eac5c94b800a?w=400',
      genre: 'Funk / Electronic',
      bpm: 116,
      energy: 0.82,
    },
    {
      title: 'Starboy',
      artist: 'The Weeknd ft. Daft Punk',
      album: 'Starboy',
      durationMs: 230453,
      uri: 'spotify:track:7MXVkk9YM5IZxh0wAE23mn',
      coverUrl: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=400',
      genre: 'R&B / Electronic',
      bpm: 93,
      energy: 0.8,
    },
    {
      title: 'Midnight City',
      artist: 'M83',
      album: "Hurry Up, We're Dreaming",
      durationMs: 243266,
      uri: 'spotify:track:1eyzqe2QqGZUmfcPZtrIyt',
      coverUrl: 'https://images.unsplash.com/photo-1518609878373-06d740f60d8b?w=400',
      genre: 'Indie Electronic',
      bpm: 105,
      energy: 0.88,
    },
    {
      title: 'One More Time',
      artist: 'Daft Punk',
      album: 'Discovery',
      durationMs: 320360,
      uri: 'spotify:track:0DiWol3AO6WpXZgp0gGlOX',
      coverUrl: 'https://images.unsplash.com/photo-1429962714451-bb934ecdc4ec?w=400',
      genre: 'French House',
      bpm: 123,
      energy: 0.95,
    },
    {
      title: 'As It Was',
      artist: 'Harry Styles',
      album: "Harry's House",
      durationMs: 167303,
      uri: 'spotify:track:4Dvkj6JhhA12EX05QKi792',
      coverUrl: 'https://images.unsplash.com/photo-1508700115892-45ecd05ae2ad?w=400',
      genre: 'Indie Pop',
      bpm: 174,
      energy: 0.74,
    },
    {
      title: 'Stay',
      artist: 'The Kid LAROI & Justin Bieber',
      album: 'F*CK LOVE 3+: OVER YOU',
      durationMs: 141800,
      uri: 'spotify:track:5PjdY0CKGZdErtk9b69Upt',
      coverUrl: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=400',
      genre: 'Pop / Hip-Hop',
      bpm: 170,
      energy: 0.84,
    },
  ];

  const tracksToInsert = defaultCatalog.map((t) => ({ ...t, addedBy: userId }));
  const inserted = await Track.insertMany(tracksToInsert);
  return {
    message: `Seeded catalog with ${inserted.length} high-quality listening party tracks.`,
    count: inserted.length,
    tracks: inserted,
  };
};

module.exports = {
  createTrack,
  searchTracks,
  getTrackById,
  retainTrack,
  deleteTrack,
  seedSampleTracks,
};
