const Playlist = require('../models/Playlist');
const Track = require('../models/Track');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const geminiService = require('./geminiService');
const trackService = require('./trackService');
const { getPaginationOptions, formatPaginationMeta } = require('../utils/pagination');

/**
 * Check if user has permission to edit the playlist
 * @param {object} playlist
 * @param {string} userId
 * @returns {boolean}
 */
const canEditPlaylist = (playlist, userId) => {
  if (!userId) return false;
  const userIdStr = userId.toString();
  if (playlist.owner.toString() === userIdStr) return true;
  return playlist.collaborators.some((c) => c.user.toString() === userIdStr && c.role === 'editor');
};

/**
 * Recalculate and update total duration of playlist
 * @param {object} playlistDoc
 */
const recalculatePlaylistDuration = async (playlistDoc) => {
  await playlistDoc.populate('tracks.track', 'durationMs');
  const total = playlistDoc.tracks.reduce((acc, item) => {
    return acc + (item.track?.durationMs || 0);
  }, 0);
  playlistDoc.totalDurationMs = total;
};

/**
 * Create a new playlist
 * @param {object} data - { name, description, isPublic, coverUrl, tags }
 * @param {string} userId
 */
const createPlaylist = async (data, userId) => {
  const playlistData = { ...data };
  if (playlistData.coverImage !== undefined) {
    playlistData.coverUrl = playlistData.coverImage;
    delete playlistData.coverImage;
  }
  const playlist = await Playlist.create({
    ...playlistData,
    owner: userId,
    collaborators: [],
    tracks: [],
    totalDurationMs: 0,
  });

  return playlist;
};

/**
 * Get playlists with pagination, search, and visibility rules
 * @param {object} query - req.query
 * @param {string} userId - Authenticated user ID
 */
const getPlaylists = async (query, userId) => {
  const { page, limit, skip, sort } = getPaginationOptions(query, {
    defaultSort: { createdAt: -1 },
  });

  const filter = {};

  if (query.filter === 'my') {
    filter.owner = userId;
  } else if (query.filter === 'saved') {
    filter.savedBy = userId;
    filter.isPublic = true;
  } else if (query.filter === 'library') {
    filter.$or = [{ owner: userId }, { savedBy: userId, isPublic: true }];
  } else if (query.filter === 'collaborations') {
    filter['collaborators.user'] = userId;
  } else {
    // Default: public playlists OR playlists owned by user
    filter.$or = [
      { isPublic: true },
      { owner: userId },
      { 'collaborators.user': userId },
      { savedBy: userId, isPublic: true },
    ];
  }

  if (query.search) {
    const escapedSearch = query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$and = [
      ...(filter.$and || []),
      {
        $or: [
          { name: { $regex: escapedSearch, $options: 'i' } },
          { description: { $regex: escapedSearch, $options: 'i' } },
        ],
      },
    ];
  }

  const [playlists, totalCount] = await Promise.all([
    Playlist.find(filter)
      .populate('owner', 'name username avatar')
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .lean(),
    Playlist.countDocuments(filter),
  ]);

  const meta = formatPaginationMeta(totalCount, page, limit);
  return { playlists, meta };
};

/**
 * Get playlist by ID with tracks and owner populated
 * @param {string} playlistId
 * @param {string} userId
 */
const getPlaylistById = async (playlistId, userId) => {
  const playlist = await Playlist.findById(playlistId)
    .populate('owner', 'name username avatar')
    .populate('collaborators.user', 'name username avatar')
    .populate('tracks.track')
    .populate('tracks.addedBy', 'name username avatar');

  if (!playlist) {
    throw ApiError.notFound('Playlist not found.');
  }

  // Access check
  const isOwner = userId && playlist.owner._id.toString() === userId.toString();
  const isCollaborator = playlist.collaborators.some(
    (c) => userId && c.user._id.toString() === userId.toString()
  );

  if (!playlist.isPublic && !isOwner && !isCollaborator) {
    throw ApiError.forbidden('This playlist is private and you do not have permission to view it.');
  }

  return playlist;
};

/**
 * Update playlist details
 * @param {string} playlistId
 * @param {object} updateData
 * @param {string} userId
 */
const updatePlaylist = async (playlistId, updateData, userId) => {
  const playlist = await Playlist.findById(playlistId);
  if (!playlist) {
    throw ApiError.notFound('Playlist not found.');
  }

  if (playlist.owner.toString() !== userId.toString()) {
    throw ApiError.forbidden('Only the playlist owner can update playlist details.');
  }

  const allowedFields = ['name', 'description', 'isPublic', 'coverUrl', 'tags'];
  if (updateData.coverImage !== undefined) {
    updateData = { ...updateData, coverUrl: updateData.coverImage };
  }
  allowedFields.forEach((field) => {
    if (updateData[field] !== undefined) {
      playlist[field] = updateData[field];
    }
  });

  await playlist.save();
  return playlist;
};

/**
 * Delete playlist
 * @param {string} playlistId
 * @param {object} user - Authenticated user
 */
const deletePlaylist = async (playlistId, user) => {
  const playlist = await Playlist.findById(playlistId);
  if (!playlist) {
    throw ApiError.notFound('Playlist not found.');
  }

  const isOwner = playlist.owner.toString() === user._id.toString();
  if (!isOwner) {
    throw ApiError.forbidden('Only the playlist owner can delete this playlist.');
  }

  await Playlist.findByIdAndDelete(playlistId);
  return { message: 'Playlist deleted successfully.' };
};

/**
 * Add track to playlist
 * @param {string} playlistId
 * @param {object} param1 - { trackId, notes }
 * @param {string} userId
 */
const addTrackToPlaylist = async (playlistId, { trackId, notes }, userId) => {
  const playlist = await Playlist.findById(playlistId);
  if (!playlist) {
    throw ApiError.notFound('Playlist not found.');
  }

  if (!canEditPlaylist(playlist, userId)) {
    throw ApiError.forbidden('You do not have permission to modify tracks in this playlist.');
  }

  const track = await Track.findById(trackId);
  if (!track) {
    throw ApiError.notFound('Track not found to add to playlist.');
  }
  await trackService.retainTrack(track);

  // Prevent duplicate track addition if desired or add to list
  const nextOrder = playlist.tracks.length;
  playlist.tracks.push({
    track: track._id,
    addedBy: userId,
    notes: notes || '',
    order: nextOrder,
    addedAt: new Date(),
  });

  await recalculatePlaylistDuration(playlist);
  await playlist.save();

  return playlist.populate('tracks.track');
};

/**
 * Remove track from playlist
 * @param {string} playlistId
 * @param {string} trackId
 * @param {string} userId
 */
const removeTrackFromPlaylist = async (playlistId, trackId, userId) => {
  const playlist = await Playlist.findById(playlistId);
  if (!playlist) {
    throw ApiError.notFound('Playlist not found.');
  }

  if (!canEditPlaylist(playlist, userId)) {
    throw ApiError.forbidden('You do not have permission to remove tracks from this playlist.');
  }

  const initialLength = playlist.tracks.length;
  playlist.tracks = playlist.tracks.filter(
    (item) =>
      item.track.toString() !== trackId.toString() && item._id.toString() !== trackId.toString()
  );

  if (playlist.tracks.length === initialLength) {
    throw ApiError.notFound('Track not found in this playlist.');
  }

  // Re-index track orders
  playlist.tracks.forEach((item, index) => {
    item.order = index;
  });

  await recalculatePlaylistDuration(playlist);
  await playlist.save();

  return playlist.populate('tracks.track');
};

/**
 * Reorder tracks in playlist
 * @param {string} playlistId
 * @param {Array<string>} orderedTrackItemIds - Array of playlistItem._id in new sequence
 * @param {string} userId
 */
const reorderTracks = async (playlistId, orderedTrackItemIds, userId) => {
  const playlist = await Playlist.findById(playlistId);
  if (!playlist) {
    throw ApiError.notFound('Playlist not found.');
  }

  if (!canEditPlaylist(playlist, userId)) {
    throw ApiError.forbidden('You do not have permission to reorder tracks in this playlist.');
  }

  const itemMap = new Map();
  playlist.tracks.forEach((item) => {
    itemMap.set(item._id.toString(), item);
  });

  const reordered = [];
  orderedTrackItemIds.forEach((id, index) => {
    const item = itemMap.get(id.toString());
    if (item) {
      item.order = index;
      reordered.push(item);
      itemMap.delete(id.toString());
    }
  });

  // Append any unmentioned items to prevent data loss
  itemMap.forEach((item) => {
    item.order = reordered.length;
    reordered.push(item);
  });

  playlist.tracks = reordered;
  await playlist.save();

  return playlist.populate('tracks.track');
};

/**
 * Add or update collaborator
 * @param {string} playlistId
 * @param {object} param1 - { collaboratorId, role }
 * @param {string} userId
 */
const addCollaborator = async (playlistId, { collaboratorId, role = 'editor' }, userId) => {
  const playlist = await Playlist.findById(playlistId);
  if (!playlist) {
    throw ApiError.notFound('Playlist not found.');
  }

  if (playlist.owner.toString() !== userId.toString()) {
    throw ApiError.forbidden('Only the playlist owner can manage collaborators.');
  }

  if (collaboratorId.toString() === userId.toString()) {
    throw ApiError.badRequest('You are already the owner of this playlist.');
  }
  if (!(await User.exists({ _id: collaboratorId }))) {
    throw ApiError.notFound('Collaborator user was not found.');
  }

  const existingIndex = playlist.collaborators.findIndex(
    (c) => c.user.toString() === collaboratorId.toString()
  );

  if (existingIndex > -1) {
    playlist.collaborators[existingIndex].role = role;
  } else {
    playlist.collaborators.push({
      user: collaboratorId,
      role,
      addedAt: new Date(),
    });
  }

  await playlist.save();
  return playlist.populate('collaborators.user', 'name username avatar');
};

const savePlaylist = async (playlistId, userId) => {
  const playlist = await Playlist.findById(playlistId);
  if (!playlist) throw ApiError.notFound('Playlist not found.');
  if (!playlist.isPublic) {
    throw ApiError.forbidden('Only public playlists can be saved to your library.');
  }
  if (playlist.owner.toString() === userId.toString()) {
    throw ApiError.badRequest('You already own this playlist.');
  }
  await Playlist.updateOne({ _id: playlist._id }, { $addToSet: { savedBy: userId } });
  return { playlistId: playlist._id, saved: true };
};

const updatePlaylistTracks = async (playlistId, operation, userId) => {
  const playlist = await Playlist.findById(playlistId);
  if (!playlist) throw ApiError.notFound('Playlist not found.');
  if (!canEditPlaylist(playlist, userId)) {
    throw ApiError.forbidden('You do not have permission to modify tracks in this playlist.');
  }

  if (operation.op === 'add') {
    const trackIds = [...new Set(operation.tracks.map(String))];
    const tracks = await Track.find({ _id: { $in: trackIds } });
    if (tracks.length !== trackIds.length) {
      throw ApiError.notFound('One or more tracks were not found.');
    }
    const existingIds = new Set(playlist.tracks.map((item) => item.track.toString()));
    const duplicate = trackIds.find((trackId) => existingIds.has(trackId));
    if (duplicate)
      throw ApiError.conflict('A track in the request already exists in this playlist.');

    for (const trackId of trackIds) {
      const track = tracks.find((item) => item._id.toString() === trackId);
      await trackService.retainTrack(track);
      playlist.tracks.push({
        track: track._id,
        addedBy: userId,
        order: playlist.tracks.length,
      });
    }
  } else if (operation.op === 'remove') {
    const ids = new Set(operation.tracks.map(String));
    const availableIds = new Set();
    playlist.tracks.forEach((item) => {
      availableIds.add(item.track.toString());
      availableIds.add(item._id.toString());
    });
    const missingIds = [...ids].filter((id) => !availableIds.has(id));
    if (missingIds.length) {
      throw ApiError.notFound('One or more requested tracks were not found in this playlist.');
    }
    const remaining = playlist.tracks.filter(
      (item) => !ids.has(item.track.toString()) && !ids.has(item._id.toString())
    );
    if (remaining.length === playlist.tracks.length) {
      throw ApiError.notFound('None of the requested tracks were found in this playlist.');
    }
    playlist.tracks = remaining;
  } else if (operation.op === 'reorder') {
    let from = operation.from;
    let to = operation.to;
    if (operation.tracks) {
      const requested = operation.tracks.map(String);
      const currentIds = playlist.tracks.map((item) => item._id.toString());
      if (
        requested.length !== currentIds.length ||
        new Set(requested).size !== currentIds.length ||
        requested.some((id) => !currentIds.includes(id))
      ) {
        throw ApiError.badRequest(
          'tracks must list every playlist item ID exactly once to reorder.'
        );
      }
      const byId = new Map(playlist.tracks.map((item) => [item._id.toString(), item]));
      playlist.tracks = requested.map((id) => byId.get(id));
    } else {
      if (from >= playlist.tracks.length || to >= playlist.tracks.length) {
        throw ApiError.badRequest('from and to must reference existing playlist positions.');
      }
      const [moved] = playlist.tracks.splice(from, 1);
      playlist.tracks.splice(to, 0, moved);
    }
  }

  playlist.tracks.forEach((item, index) => {
    item.order = index;
  });
  await recalculatePlaylistDuration(playlist);
  await playlist.save();
  return playlist.populate('tracks.track');
};

/**
 * Generate a smart playlist using Gemini AI
 * @param {object} param0 - { prompt, mood, genre, count }
 * @param {string} userId
 */
const generateAiPlaylist = async ({ prompt, mood, genre, count = 5 }, userId) => {
  const aiResult = await geminiService.generateSmartPlaylist({
    prompt,
    mood,
    genre,
    count,
  });

  const createdTracks = [];
  for (const t of aiResult.tracks) {
    let track = await Track.findOne({
      title: { $regex: `^${t.title}$`, $options: 'i' },
      artist: { $regex: `^${t.artist}$`, $options: 'i' },
    });

    if (!track) {
      track = await Track.create({
        title: t.title,
        artist: t.artist,
        album: t.album || 'AI Jam Selection',
        durationMs: t.durationMs || 210000,
        uri: `spotify:track:ai_${Date.now()}_${Math.random().toString(36).substring(7)}`,
        genre: t.genre || genre || 'Pop',
        bpm: t.bpm || 120,
        energy: t.energy || 0.8,
        coverUrl: 'https://images.unsplash.com/photo-1518609878373-06d740f60d8b?w=400',
        addedBy: userId,
      });
    }
    createdTracks.push(track);
  }

  // Create playlist
  const playlistTracks = createdTracks.map((tr, index) => ({
    track: tr._id,
    addedBy: userId,
    notes: `Curated by Gemini AI (${aiResult.name})`,
    order: index,
    addedAt: new Date(),
  }));

  const totalDuration = createdTracks.reduce((acc, tr) => acc + tr.durationMs, 0);

  const playlist = await Playlist.create({
    name: aiResult.name,
    description: aiResult.description,
    isPublic: true,
    owner: userId,
    tracks: playlistTracks,
    totalDurationMs: totalDuration,
    isAiGenerated: true,
    aiPrompt: prompt || `${mood} ${genre}`,
    tags: ['AI-Curated', mood, genre].filter(Boolean),
  });

  return playlist.populate('tracks.track');
};

module.exports = {
  createPlaylist,
  getPlaylists,
  getPlaylistById,
  updatePlaylist,
  deletePlaylist,
  addTrackToPlaylist,
  removeTrackFromPlaylist,
  reorderTracks,
  updatePlaylistTracks,
  savePlaylist,
  addCollaborator,
  generateAiPlaylist,
};
