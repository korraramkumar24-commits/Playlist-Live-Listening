const crypto = require('crypto');
const mongoose = require('mongoose');
const Room = require('../models/Room');
const RoomParticipant = require('../models/RoomParticipant');
const QueueItem = require('../models/QueueItem');
const Vote = require('../models/Vote');
const Ban = require('../models/Ban');
const Track = require('../models/Track');
const User = require('../models/User');
const trackService = require('./trackService');
const Playlist = require('../models/Playlist');
const ApiError = require('../utils/ApiError');
const geminiService = require('./geminiService');
const { getPaginationOptions, formatPaginationMeta } = require('../utils/pagination');

const assertRoomVisibility = async (room, userId) => {
  if (!room.isPrivate && room.isPublic !== false) return;

  const userIdStr = userId?._id ? userId._id.toString() : userId?.toString();
  const hostId = room.host?._id ? room.host._id.toString() : room.host?.toString();
  if (userIdStr && userIdStr === hostId) return;

  const isActiveParticipant =
    userIdStr &&
    (await RoomParticipant.exists({
      room: room._id,
      user: userIdStr,
      isActive: true,
    }));
  if (!isActiveParticipant) {
    throw ApiError.forbidden('Join this private listening room to view its details.');
  }
};

// Safe socket helper to broadcast to room across multiple channel aliases
const safeBroadcastToRoom = (room, event, payload) => {
  try {
    const { getIO } = require('../config/socket');
    const io = getIO();
    if (io) {
      const targets = new Set();
      if (room._id) {
        const idStr = room._id.toString();
        targets.add(`room:${idStr}`);
        targets.add(idStr);
      }
      if (room.code) {
        targets.add(`room:${room.code}`);
        targets.add(room.code);
      }
      let broadcaster = io;
      for (const target of targets) {
        broadcaster = broadcaster.to(target);
      }
      broadcaster.emit(event, payload);
    }
  } catch (_err) {
    // Socket not initialized or offline in unit test context, safely ignore
  }
};

const safeBroadcast = (roomCode, event, payload) => {
  try {
    const { getIO } = require('../config/socket');
    const io = getIO();
    if (io) {
      io.to(`room:${roomCode}`).to(roomCode).emit(event, payload);
    }
  } catch (_err) {
    // Ignore in tests
  }
};

const sortQueueItems = (items, orderMode = 'score') =>
  [...items].sort((a, b) => {
    if (Boolean(a.isPinned) !== Boolean(b.isPinned)) return a.isPinned ? -1 : 1;
    if (orderMode === 'manual' && (a.order || 0) !== (b.order || 0)) {
      return (a.order || 0) - (b.order || 0);
    }
    if ((b.score || 0) !== (a.score || 0)) return (b.score || 0) - (a.score || 0);
    return new Date(a.addedAt).getTime() - new Date(b.addedAt).getTime();
  });

const getRoomRole = async (room, user) => {
  const userId = user._id.toString();
  if (room.host.toString() === userId) return 'host';

  const persistedParticipant = await RoomParticipant.findOne({
    room: room._id,
    user: user._id,
    isActive: true,
  }).select('role');
  if (persistedParticipant) return persistedParticipant.role;
  return room.participants.find((participant) => participant.user.toString() === userId)?.role;
};

const ensureQueueItemDocument = async (room, queueItem) => {
  let document = await QueueItem.findOne({ _id: queueItem._id, room: room._id });
  if (document) return document;

  try {
    return await QueueItem.create({
      _id: queueItem._id,
      room: room._id,
      track: queueItem.track?._id || queueItem.track,
      addedBy: queueItem.addedBy?._id || queueItem.addedBy,
      order: queueItem.order || 0,
      upvotes: queueItem.upvotes || 0,
      downvotes: queueItem.downvotes || 0,
      score: queueItem.score || 0,
      voteCount: queueItem.voteCount || 0,
      isPinned: queueItem.isPinned || false,
      status: 'queued',
    });
  } catch (error) {
    if (error.code !== 11000) throw error;
    document = await QueueItem.findOne({ _id: queueItem._id, room: room._id });
    if (!document) throw error;
    return document;
  }
};

const transitionQueueVote = async (room, queueItem, user, targetValue, remove = false) => {
  const voteQuery = {
    room: room._id,
    user: user._id,
    $or: [{ queueItem: queueItem._id }, { item: queueItem._id }],
  };

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const existingVote = await Vote.findOne(voteQuery);
    if (!existingVote) {
      if (remove) return null;
      try {
        await Vote.create({
          room: room._id,
          queueItem: queueItem._id,
          item: queueItem._id,
          user: user._id,
          value: targetValue,
          type: targetValue === 1 ? 'queue_upvote' : 'queue_downvote',
        });
        return {
          oldValue: 0,
          newValue: targetValue,
          hasVoted: true,
          userVote: targetValue,
        };
      } catch (error) {
        if (error.code !== 11000) throw error;
      }
      continue;
    }

    if (remove || existingVote.value === targetValue) {
      const deleted = await Vote.deleteOne({
        _id: existingVote._id,
        value: existingVote.value,
      });
      if (deleted.deletedCount === 1) {
        return {
          oldValue: existingVote.value,
          newValue: 0,
          hasVoted: false,
          userVote: null,
        };
      }
      continue;
    }

    const updated = await Vote.updateOne(
      { _id: existingVote._id, value: existingVote.value },
      {
        $set: {
          value: targetValue,
          type: targetValue === 1 ? 'queue_upvote' : 'queue_downvote',
        },
      }
    );
    if (updated.modifiedCount === 1) {
      return {
        oldValue: existingVote.value,
        newValue: targetValue,
        hasVoted: true,
        userVote: targetValue,
      };
    }
  }

  throw ApiError.conflict('Vote changed concurrently; please retry.');
};

const applyQueueVoteDelta = async (room, queueItem, userId, oldValue, newValue) => {
  const upvoteDelta = Number(newValue === 1) - Number(oldValue === 1);
  const downvoteDelta = Number(newValue === -1) - Number(oldValue === -1);
  const delta = {
    upvotes: upvoteDelta,
    downvotes: downvoteDelta,
    score: upvoteDelta - downvoteDelta,
    voteCount: upvoteDelta + downvoteDelta,
  };

  await ensureQueueItemDocument(room, queueItem);
  const updatedQueueItem = await QueueItem.findOneAndUpdate(
    { _id: queueItem._id, room: room._id, status: 'queued' },
    { $inc: delta },
    { new: true }
  );
  if (!updatedQueueItem) {
    throw ApiError.conflict('Queue item is no longer available for voting.');
  }

  const roomUpdate = {
    $inc: {
      'queue.$.upvotes': upvoteDelta,
      'queue.$.downvotes': downvoteDelta,
      'queue.$.score': delta.score,
      'queue.$.voteCount': delta.voteCount,
    },
  };
  if (newValue === 1 && oldValue !== 1) {
    roomUpdate.$addToSet = { 'queue.$.votes': userId };
  } else if (oldValue === 1 && newValue !== 1) {
    roomUpdate.$pull = { 'queue.$.votes': userId };
  }
  const roomUpdateResult = await Room.updateOne(
    { _id: room._id, 'queue._id': queueItem._id },
    roomUpdate
  );
  if (!roomUpdateResult.matchedCount) {
    throw ApiError.conflict('Queue item was removed while updating its vote.');
  }

  return updatedQueueItem;
};

/**
 * Generate a clean 6-character uppercase room code (e.g. JAM8F2)
 */
const generateUniqueRoomCode = async () => {
  let code = '';
  let exists = true;
  while (exists) {
    const randomHex = crypto.randomBytes(3).toString('hex').toUpperCase();
    code = `JAM-${randomHex}`;
    const found = await Room.findOne({ code });
    if (!found) exists = false;
  }
  return code;
};

/**
 * Create a new listening party room
 * @param {object} data - { title, name, description, type, genre, genres, tags, isPublic, maxParticipants, chatEnabled, queueMode, passcode, playlistId, settings }
 * @param {string} userId
 */
const createRoom = async (data, userId) => {
  const code = await generateUniqueRoomCode();
  const host = await User.findById(userId).select('username');
  if (!host) throw ApiError.notFound('Room host was not found.');
  const roomName = data.title || data.name;
  const isPublic = data.isPublic !== undefined ? data.isPublic : !data.isPrivate;
  const isPrivate = !isPublic;
  const genres = data.genres || (data.genre ? [data.genre] : data.tags || []);
  const queueMode = data.queueMode || 'open';
  const chatEnabled = data.chatEnabled !== undefined ? data.chatEnabled : true;
  const maxParticipants = data.maxParticipants || (data.settings?.maxParticipants ?? 50);

  const room = new Room({
    name: roomName,
    title: roomName,
    code,
    inviteCode: code,
    description: data.description || '',
    type: data.type || 'music',
    genres,
    tags: data.tags || genres,
    language: data.language || '',
    hostUsername: host.username,
    host: userId,
    isPublic,
    isPrivate,
    chatEnabled,
    queueMode,
    maxParticipants,
    passcode: data.passcode,
    participants: [
      {
        user: userId,
        role: 'host',
        joinedAt: new Date(),
        lastActiveAt: new Date(),
      },
    ],
    settings: {
      allowGuestQueue: queueMode !== 'host-only',
      queueMode,
      voteToSkipThreshold: data.settings?.voteToSkipThreshold ?? 0.5,
      aiDjEnabled: data.settings?.aiDjEnabled ?? true,
      chatEnabled,
      maxParticipants,
    },
    playbackState: {
      isPlaying: false,
      positionMs: 0,
      seekPosition: 0,
      startedAtServerTime: null,
      lastUpdatedAt: new Date(),
      updatedAt: new Date(),
      playbackRate: 1.0,
    },
    queue: [],
    history: [],
    skipVotes: [],
  });

  // If initial playlist is specified, preload tracks into queue
  if (data.playlistId) {
    const playlist = await Playlist.findById(data.playlistId).populate('tracks.track');
    if (playlist && playlist.tracks.length > 0) {
      room.currentPlaylist = playlist._id;
      const initialQueue = playlist.tracks
        .filter((item) => item.track)
        .map((item, index) => ({
          track: item.track._id,
          addedBy: userId,
          addedAt: new Date(Date.now() + index * 100),
          votes: [],
          voteCount: 0,
        }));

      if (initialQueue.length > 0) {
        room.playbackState.currentTrack = initialQueue[0].track;
        room.queue = initialQueue.slice(1);
      }
    }
  }

  await room.save();

  // Create persisted RoomParticipant
  await RoomParticipant.findOneAndUpdate(
    { room: room._id, user: userId },
    {
      room: room._id,
      user: userId,
      role: 'host',
      isActive: true,
      joinedAt: new Date(),
      lastActiveAt: new Date(),
    },
    { upsert: true, new: true }
  );

  return room.populate([
    { path: 'host', select: 'name username avatar' },
    { path: 'playbackState.currentTrack' },
    { path: 'participants.user', select: 'name username avatar' },
  ]);
};

/**
 * List public or active rooms with pagination
 * @param {object} query
 */
const listRooms = async (query) => {
  const { page, limit, skip, sort } = getPaginationOptions(query, {
    defaultSort: { createdAt: -1 },
  });

  const filter = { isActive: true };

  if (query.isPublic !== undefined) {
    filter.isPublic = query.isPublic === 'true' || query.isPublic === true;
  } else if (query.isPrivate !== undefined) {
    filter.isPrivate = query.isPrivate === 'true' || query.isPrivate === true;
  } else {
    filter.isPrivate = false; // By default list only public rooms
  }

  if (query.search) {
    filter.$or = [
      { name: { $regex: query.search, $options: 'i' } },
      { title: { $regex: query.search, $options: 'i' } },
      { code: { $regex: query.search, $options: 'i' } },
    ];
  }

  const [rooms, totalCount] = await Promise.all([
    Room.find(filter)
      .populate('host', 'name username avatar')
      .populate('playbackState.currentTrack', 'title artist coverUrl durationMs')
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .lean(),
    Room.countDocuments(filter),
  ]);

  // Map rooms to include participant count and authoritative state
  const formattedRooms = rooms.map((r) => ({
    _id: r._id,
    name: r.name,
    title: r.title || r.name,
    code: r.code,
    inviteCode: r.inviteCode || r.code,
    description: r.description,
    type: r.type,
    genres: r.genres,
    host: r.host,
    isPublic: r.isPublic !== undefined ? r.isPublic : !r.isPrivate,
    participantCount: r.participants ? r.participants.length : 0,
    currentTrack: r.playbackState?.currentTrack,
    isPlaying: r.playbackState?.isPlaying || false,
    createdAt: r.createdAt,
  }));

  const meta = formatPaginationMeta(totalCount, page, limit);
  return { rooms: formattedRooms, meta };
};

/**
 * Get room by ID or Room Code with computed authoritative playback position
 * @param {string} idOrCode
 * @param {string} userId
 */
const getRoomDetails = async (idOrCode, userId) => {
  const strId = String(idOrCode);
  const query = strId.includes('JAM-')
    ? { $or: [{ code: strId.toUpperCase() }, { inviteCode: strId.toUpperCase() }] }
    : { _id: idOrCode };

  const room = await Room.findOne(query)
    .populate('host', 'name username avatar')
    .populate('participants.user', 'name username avatar')
    .populate('playbackState.currentTrack')
    .populate('queue.track')
    .populate('queue.addedBy', 'name username avatar')
    .populate('history.track');

  if (!room) {
    throw ApiError.notFound('Listening party room not found.');
  }

  await assertRoomVisibility(room, userId);

  const trackDuration = room.playbackState.currentTrack?.durationMs;
  const authoritativePosition = room.getAuthoritativePosition(trackDuration);
  const authoritativePositionMs = room.getAuthoritativePositionMs(trackDuration);

  // Determine calling user's room role
  const userIdStr = userId ? userId.toString() : '';
  const participant = room.participants.find((p) => p.user._id.toString() === userIdStr);
  const userRoomRole =
    room.host._id.toString() === userIdStr ? 'host' : participant?.role || 'viewer';

  const liveParticipantCount = await RoomParticipant.countDocuments({
    room: room._id,
    isActive: true,
  });

  const roomObj = room.toObject();
  roomObj.playbackState.positionMs = authoritativePositionMs;
  roomObj.playbackState.authoritativePosition = authoritativePosition;
  roomObj.playbackState.serverTime = Date.now();
  roomObj.playbackState.startedAtServerTime = room.playbackState.startedAtServerTime;
  roomObj.userRoomRole = userRoomRole;
  roomObj.activeParticipantsCount = Math.max(liveParticipantCount, room.participants.length);
  roomObj.liveParticipantCount = roomObj.activeParticipantsCount;

  return roomObj;
};

/**
 * Update room settings (host or admin)
 * @param {string} roomId
 * @param {object} updateData
 * @param {object} user
 */
const updateRoom = async (roomId, updateData, user) => {
  const strId = String(roomId);
  const query = strId.includes('JAM-') ? { code: strId.toUpperCase() } : { _id: roomId };
  const room = await Room.findOne(query);

  if (!room || !room.isActive) {
    throw ApiError.notFound('Room not found or has been closed.');
  }

  const userIdStr = user._id.toString();
  if (room.host.toString() !== userIdStr && user.role !== 'admin') {
    throw ApiError.forbidden('Only the room host can update room settings.');
  }

  if (updateData.title) {
    room.title = updateData.title;
    room.name = updateData.title;
  } else if (updateData.name) {
    room.title = updateData.name;
    room.name = updateData.name;
  }

  if (updateData.description !== undefined) room.description = updateData.description;
  if (updateData.type) room.type = updateData.type;
  if (updateData.language !== undefined) room.language = updateData.language;
  if (updateData.genres) room.genres = updateData.genres;
  if (updateData.tags) room.tags = updateData.tags;
  if (updateData.isPublic !== undefined) {
    room.isPublic = updateData.isPublic;
    room.isPrivate = !updateData.isPublic;
  } else if (updateData.isPrivate !== undefined) {
    room.isPrivate = updateData.isPrivate;
    room.isPublic = !updateData.isPrivate;
  }

  if (updateData.maxParticipants) {
    room.maxParticipants = updateData.maxParticipants;
    room.settings.maxParticipants = updateData.maxParticipants;
  }
  if (updateData.chatEnabled !== undefined) {
    room.chatEnabled = updateData.chatEnabled;
    room.settings.chatEnabled = updateData.chatEnabled;
  }
  if (updateData.queueMode) {
    room.queueMode = updateData.queueMode;
    room.settings.queueMode = updateData.queueMode;
    room.settings.allowGuestQueue = updateData.queueMode !== 'host-only';
  }
  if (updateData.settings) {
    room.settings = { ...room.settings.toObject(), ...updateData.settings };
  }

  await room.save();

  safeBroadcastToRoom(room, 'room:settings_updated', {
    roomId: room._id,
    title: room.title,
    description: room.description,
    isPublic: room.isPublic,
    settings: room.settings,
  });

  return getRoomDetails(room._id, user._id);
};

/**
 * Close room (host or admin)
 * @param {string} roomId
 * @param {object} user
 */
const closeRoom = async (roomId, user) => {
  const strId = String(roomId);
  const query = strId.includes('JAM-') ? { code: strId.toUpperCase() } : { _id: roomId };
  const room = await Room.findOne(query);

  if (!room || !room.isActive) {
    throw ApiError.notFound('Room not found or inactive.');
  }

  const userIdStr = user._id.toString();
  if (room.host.toString() !== userIdStr && user.role !== 'admin') {
    throw ApiError.forbidden('Only the room host or a platform admin can close this room.');
  }

  room.isActive = false;
  room.closedAt = new Date();
  room.playbackState.isPlaying = false;
  room.playbackState.startedAtServerTime = null;
  await room.save();

  await RoomParticipant.updateMany({ room: room._id }, { isActive: false });

  safeBroadcastToRoom(room, 'room:closed', {
    roomId: room._id,
    roomCode: room.code,
    reason: 'Room has been closed by host or administrator.',
  });

  return { message: 'Room closed successfully.' };
};

/**
 * Join a room by code or ID
 * @param {string} codeOrId
 * @param {string} [passcode]
 * @param {object} user - Authenticated user
 */
const joinRoom = async (codeOrId, passcode, user, inviteCode) => {
  const strCode = String(codeOrId);
  const query = strCode.includes('JAM-')
    ? { $or: [{ code: strCode.toUpperCase() }, { inviteCode: strCode.toUpperCase() }] }
    : { _id: codeOrId };
  const room = await Room.findOne(query).select('+passcode');

  if (!room || !room.isActive) {
    throw ApiError.notFound('Room does not exist or has ended.');
  }

  // Account status check
  if (user.status === 'banned') {
    throw ApiError.forbidden('Your account has been banned from the platform.');
  }

  // Check room ban
  const ban = await Ban.findOne({
    user: user._id,
    isActive: true,
    $and: [
      { $or: [{ scope: 'global' }, { scope: 'room', room: room._id }] },
      { $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }] },
    ],
  });
  if (ban) {
    throw ApiError.forbidden('You are banned from this listening party.');
  }

  if (room.isPrivate) {
    const suppliedInviteCode = String(inviteCode || strCode).toUpperCase();
    const isMatchingInviteCode =
      suppliedInviteCode === (room.code || '').toUpperCase() ||
      suppliedInviteCode === (room.inviteCode || '').toUpperCase();
    const hasValidPasscode = Boolean(room.passcode && passcode === room.passcode);

    if (!isMatchingInviteCode && !hasValidPasscode) {
      throw ApiError.unauthorized('Incorrect passcode for this private listening room.');
    }
  }

  const userIdStr = user._id.toString();
  const existingIndex = room.participants.findIndex((p) => p.user.toString() === userIdStr);
  const existingParticipant = await RoomParticipant.findOne({ room: room._id, user: user._id });

  const maxParticipants = room.maxParticipants || room.settings?.maxParticipants || 50;
  const participantCount = Math.max(
    room.participants.length,
    await RoomParticipant.countDocuments({ room: room._id, isActive: true })
  );
  if (existingIndex === -1 && participantCount >= maxParticipants) {
    throw ApiError.badRequest('Room has reached its maximum participant limit.');
  }

  const isHost = room.host.toString() === userIdStr;
  const participantRole = isHost ? 'host' : existingParticipant?.role || 'listener';

  if (existingIndex > -1) {
    room.participants[existingIndex].lastActiveAt = new Date();
    room.participants[existingIndex].role = participantRole;
  } else {
    room.participants.push({
      user: user._id,
      role: participantRole,
      joinedAt: new Date(),
      lastActiveAt: new Date(),
    });
  }

  await room.save();

  // Upsert in RoomParticipant collection
  await RoomParticipant.findOneAndUpdate(
    { room: room._id, user: user._id },
    {
      room: room._id,
      user: user._id,
      role: participantRole,
      isActive: true,
      lastActiveAt: new Date(),
    },
    { upsert: true, new: true }
  );

  // Broadcast presence to room sockets
  const joinPayload = {
    user: {
      _id: user._id,
      name: user.name,
      username: user.username,
      avatar: user.avatar,
    },
    role: participantRole,
    participantCount: room.participants.length,
    joinedAt: new Date(),
  };

  safeBroadcastToRoom(room, 'participant:joined', joinPayload);
  safeBroadcastToRoom(room, 'room:user_joined', joinPayload);

  return getRoomDetails(room._id, user._id);
};

/**
 * Leave a room
 * @param {string} roomId
 * @param {string} userId
 */
const leaveRoom = async (roomId, userId) => {
  const strId = String(roomId);
  const query = strId.includes('JAM-') ? { code: strId.toUpperCase() } : { _id: roomId };
  const room = await Room.findOne(query);

  if (!room || !room.isActive) {
    throw ApiError.notFound('Room not found.');
  }

  const userIdStr = userId.toString();
  room.participants = room.participants.filter((p) => p.user.toString() !== userIdStr);

  // Update persisted RoomParticipant
  await RoomParticipant.findOneAndUpdate(
    { room: room._id, user: userId },
    { isActive: false, socketId: null, lastActiveAt: new Date() }
  );

  // If host leaves and other participants remain, promote next participant to host
  if (room.host.toString() === userIdStr && room.participants.length > 0) {
    const coHost = room.participants.find((p) => p.role === 'co-host');
    const newHost = coHost || room.participants[0];
    room.host = newHost.user;
    newHost.role = 'host';

    await RoomParticipant.findOneAndUpdate(
      { room: room._id, user: newHost.user },
      { role: 'host' }
    );
  } else if (room.participants.length === 0) {
    room.playbackState.isPlaying = false;
    room.playbackState.startedAtServerTime = null;
    room.playbackState.lastUpdatedAt = new Date();
  }

  await room.save();

  const leavePayload = {
    userId,
    participantCount: room.participants.length,
    newHostId: room.host,
  };

  safeBroadcastToRoom(room, 'participant:left', leavePayload);
  safeBroadcastToRoom(room, 'room:user_left', leavePayload);

  return { message: 'Left room successfully.' };
};

/**
 * Authoritative Playback Controller
 * Never trusts client playback position. Computes and broadcasts verified state.
 *
 * @param {string} roomId
 * @param {'play'|'pause'|'seek'|'skip'|'next'|'previous'} action
 * @param {object} payload - { position: number, positionMs: number }
 * @param {object} user - Authenticated user
 */
const updatePlayback = async (roomId, action, payload = {}, user, options = {}) => {
  const strId = String(roomId);
  const query = strId.includes('JAM-') ? { code: strId.toUpperCase() } : { _id: roomId };
  const room = await Room.findOne(query).populate('playbackState.currentTrack');

  if (!room || !room.isActive) {
    throw ApiError.notFound('Room not found or inactive.');
  }

  const userIdStr = user._id.toString();
  const isHost = room.host.toString() === userIdStr;
  const participant = room.participants.find((p) => p.user.toString() === userIdStr);
  const persistedParticipant = await RoomParticipant.findOne({
    room: room._id,
    user: user._id,
    isActive: true,
  });
  const isCoHost =
    (participant && participant.role === 'co-host') ||
    (persistedParticipant && persistedParticipant.role === 'co-host');
  const isSystem = options.isSystem || false;

  if (!isSystem && !isHost && !isCoHost) {
    throw ApiError.forbidden('Only the room host or a co-host can control playback.');
  }

  const trackDuration = room.playbackState.currentTrack?.durationMs;
  let djCommentary = null;
  let dequeuedQueueItemId = null;

  switch (action) {
    case 'play': {
      if (!room.playbackState.isPlaying) {
        room.playbackState.isPlaying = true;
        room.playbackState.startedAtServerTime = Date.now();
        room.playbackState.lastUpdatedAt = new Date();
        room.playbackState.updatedAt = new Date();
        if (!room.playbackState.startedAt) {
          room.playbackState.startedAt = new Date();
        }
      }
      break;
    }

    case 'pause': {
      if (room.playbackState.isPlaying) {
        const currentMs = room.getAuthoritativePositionMs(trackDuration);
        room.playbackState.positionMs = currentMs;
        room.playbackState.seekPosition = currentMs / 1000;
        room.playbackState.isPlaying = false;
        room.playbackState.startedAtServerTime = null;
        room.playbackState.lastUpdatedAt = new Date();
        room.playbackState.updatedAt = new Date();
      }
      break;
    }

    case 'seek': {
      let targetMs;
      if (payload.positionMs !== undefined) {
        targetMs = parseFloat(payload.positionMs);
      } else if (payload.position !== undefined) {
        targetMs = parseFloat(payload.position) * 1000;
      } else {
        targetMs = 0;
      }

      if (isNaN(targetMs) || targetMs < 0) {
        throw ApiError.badRequest('Invalid seek target position.');
      }
      const maxMs = trackDuration || Infinity;
      targetMs = Math.min(targetMs, maxMs);
      room.playbackState.positionMs = targetMs;
      room.playbackState.seekPosition = targetMs / 1000;
      room.playbackState.startedAtServerTime = room.playbackState.isPlaying ? Date.now() : null;
      room.playbackState.lastUpdatedAt = new Date();
      room.playbackState.updatedAt = new Date();
      break;
    }

    case 'skip':
    case 'next': {
      // Archive currently playing track to history
      if (room.playbackState.currentTrack) {
        const playedTrackId =
          room.playbackState.currentTrack._id || room.playbackState.currentTrack;
        room.history.unshift({
          track: playedTrackId,
          playedAt: new Date(),
        });
        await QueueItem.updateMany(
          { room: room._id, track: playedTrackId, status: { $in: ['queued', 'playing'] } },
          { status: 'played', playedAt: new Date() }
        );
      }

      if (room.queue.length > 0) {
        room.queue = sortQueueItems(room.queue, room.settings?.queueOrderMode);
        const nextItem = room.queue.shift();
        dequeuedQueueItemId = nextItem._id;
        await QueueItem.findByIdAndUpdate(nextItem._id, { status: 'playing' });
        const previousTrack = room.playbackState.currentTrack;
        const nextTrack = await Track.findById(nextItem.track);

        room.playbackState.currentTrack = nextTrack;
        room.playbackState.positionMs = 0;
        room.playbackState.seekPosition = 0;
        room.playbackState.isPlaying = true;
        room.playbackState.startedAt = new Date();
        room.playbackState.startedAtServerTime = Date.now();
        room.playbackState.lastUpdatedAt = new Date();
        room.playbackState.updatedAt = new Date();
        room.skipVotes = [];

        // Generate AI DJ commentary if enabled
        if (room.settings?.aiDjEnabled) {
          try {
            djCommentary = await geminiService.getAiDjCommentary({
              currentTrack: previousTrack,
              nextTrack,
              roomMood: 'upbeat',
              participantCount: room.participants.length,
            });
            if (djCommentary) {
              room.chatMessages.push({
                user: room.host,
                content: djCommentary,
                type: 'dj',
                createdAt: new Date(),
              });
            }
          } catch (_e) {
            // Ignore DJ error to not block playback transition
          }
        }
      } else {
        // Queue empty
        room.playbackState.isPlaying = false;
        room.playbackState.positionMs = 0;
        room.playbackState.seekPosition = 0;
        room.playbackState.startedAtServerTime = null;
        room.playbackState.lastUpdatedAt = new Date();
        room.playbackState.updatedAt = new Date();
      }
      break;
    }

    case 'previous': {
      if (room.history.length > 0) {
        const prevItem = room.history.shift();
        const prevTrack = await Track.findById(prevItem.track);

        if (room.playbackState.currentTrack) {
          room.queue.unshift({
            track: room.playbackState.currentTrack._id,
            addedBy: user._id,
            addedAt: new Date(),
            votes: [],
            voteCount: 0,
          });
        }

        room.playbackState.currentTrack = prevTrack;
        room.playbackState.positionMs = 0;
        room.playbackState.seekPosition = 0;
        room.playbackState.isPlaying = true;
        room.playbackState.startedAt = new Date();
        room.playbackState.startedAtServerTime = Date.now();
        room.playbackState.lastUpdatedAt = new Date();
        room.playbackState.updatedAt = new Date();
        room.skipVotes = [];
      } else {
        // Just restart current track from beginning
        room.playbackState.positionMs = 0;
        room.playbackState.seekPosition = 0;
        room.playbackState.startedAtServerTime = Date.now();
        room.playbackState.lastUpdatedAt = new Date();
        room.playbackState.updatedAt = new Date();
      }
      break;
    }

    default:
      throw ApiError.badRequest(`Unknown playback action: ${action}`);
  }

  await room.save();

  if (action === 'next' || action === 'skip') {
    if (dequeuedQueueItemId) {
      safeBroadcastToRoom(room, 'queue:item-removed', {
        itemId: dequeuedQueueItemId,
        reason: 'now_playing',
      });
    }
    safeBroadcastToRoom(room, 'queue:updated', { queue: room.queue });
  }

  const authoritativePosMs = room.getAuthoritativePositionMs(trackDuration);
  const authoritativePosSec = authoritativePosMs / 1000;

  // Broadcast authoritative sync to all room sockets
  const syncPayload = {
    action,
    isPlaying: room.playbackState.isPlaying,
    positionMs: authoritativePosMs,
    seekPosition: authoritativePosSec,
    startedAtServerTime: room.playbackState.startedAtServerTime,
    serverTime: Date.now(),
    currentTrack: room.playbackState.currentTrack,
    djCommentary,
  };

  safeBroadcastToRoom(room, 'playback:update', syncPayload);
  safeBroadcastToRoom(room, 'playback:sync', syncPayload);

  return {
    playbackState: {
      ...room.playbackState.toObject(),
      positionMs: room.playbackState.positionMs,
      authoritativePosition:
        room.playbackState.seekPosition !== undefined && room.playbackState.seekPosition !== null
          ? room.playbackState.seekPosition
          : Math.round(authoritativePosSec),
      authoritativePositionMs: authoritativePosMs,
    },
    djCommentary,
  };
};

/**
 * Late-joiner snapshot: current track, positionMs, isPlaying, serverTime, queue
 * @param {string} roomId
 * @param {string} [userId]
 */
const getRoomState = async (roomId, userId) => {
  const strId = String(roomId);
  const query = strId.includes('JAM-') ? { code: strId.toUpperCase() } : { _id: roomId };

  const room = await Room.findOne(query)
    .populate('playbackState.currentTrack')
    .populate('queue.track')
    .populate('queue.addedBy', 'name username avatar')
    .populate('host', 'name username avatar');

  if (!room || !room.isActive) {
    throw ApiError.notFound('Room not found or inactive.');
  }

  await assertRoomVisibility(room, userId);

  const trackDuration = room.playbackState.currentTrack?.durationMs;
  const authoritativeMs = room.getAuthoritativePositionMs(trackDuration);

  return {
    roomId: room._id,
    roomCode: room.code,
    currentTrack: room.playbackState.currentTrack,
    positionMs: authoritativeMs,
    isPlaying: room.playbackState.isPlaying,
    startedAtServerTime: room.playbackState.startedAtServerTime,
    serverTime: Date.now(),
    queue: room.queue,
    playbackState: {
      ...room.playbackState.toObject(),
      positionMs: authoritativeMs,
      authoritativePosition: authoritativeMs / 1000,
      serverTime: Date.now(),
    },
  };
};

/**
 * Retrieve room queue ordered by score descending then addedAt ascending
 * @param {string} roomId
 * @param {object} [user]
 */
const getQueue = async (roomId, user, queryParams = {}) => {
  const strId = String(roomId);
  const query = strId.includes('JAM-') ? { code: strId.toUpperCase() } : { _id: roomId };
  const room = await Room.findOne(query)
    .populate('queue.track')
    .populate('queue.addedBy', 'name username avatar');

  if (!room || !room.isActive) {
    throw ApiError.notFound('Room not found or inactive.');
  }

  const { page, limit, skip } = getPaginationOptions(queryParams, {
    defaultLimit: 20,
    maxLimit: 100,
  });
  const sortedQueue = sortQueueItems(room.queue, room.settings?.queueOrderMode);

  let userVoteMap = new Map();
  if (user) {
    const userVotes = await Vote.find({
      room: room._id,
      user: user._id,
      type: { $in: ['queue_vote', 'queue_upvote', 'queue_downvote'] },
    });
    userVotes.forEach((v) => {
      const targetId = (v.queueItem || v.item)?.toString();
      if (targetId) userVoteMap.set(targetId, v.value);
    });
  }

  const queueWithVotes = sortedQueue.slice(skip, skip + limit).map((item) => {
    const obj = item.toObject ? item.toObject() : { ...item };
    obj.userVote = userVoteMap.get(item._id.toString()) || null;
    return obj;
  });

  return {
    queue: queueWithVotes,
    totalItems: sortedQueue.length,
    meta: formatPaginationMeta(sortedQueue.length, page, limit),
  };
};

/**
 * Add track to the room queue
 * @param {string} roomId
 * @param {string|object} trackPayload - trackId or external track metadata
 * @param {object} user - Authenticated user
 */
const addToQueue = async (roomId, trackPayload, user) => {
  const strId = String(roomId);
  const query = strId.includes('JAM-') ? { code: strId.toUpperCase() } : { _id: roomId };
  const room = await Room.findOne(query);
  if (!room || !room.isActive) {
    throw ApiError.notFound('Room not found or inactive.');
  }

  const userIdStr = user._id.toString();
  const userRoomRole = await getRoomRole(room, user);
  const isHost = userRoomRole === 'host';
  const isCoHost = userRoomRole === 'co-host';
  const isAdmin = user.role === 'admin';
  if (!userRoomRole && !isAdmin) {
    throw ApiError.forbidden('Join the room before adding tracks to its queue.');
  }

  // 1. Respect queueMode ('host-only' | 'open' | 'vote')
  const effectiveQueueMode = room.queueMode || room.settings?.queueMode || 'open';
  if (effectiveQueueMode === 'host-only' && !isHost && !isCoHost && !isAdmin) {
    throw ApiError.forbidden('Only the room host or a co-host can add tracks in host-only mode.');
  }
  if (!room.settings.allowGuestQueue && !isHost && !isCoHost && !isAdmin) {
    throw ApiError.forbidden('Guest queueing has been disabled by the room host.');
  }

  // 2. Per-user limit
  const maxLimit = room.settings?.maxQueuePerUser || 10;
  const userQueuedCount = room.queue.filter((q) => q.addedBy.toString() === userIdStr).length;
  if (!isHost && !isCoHost && !isAdmin && userQueuedCount >= maxLimit) {
    throw ApiError.badRequest(
      `You have reached the per-user limit of ${maxLimit} queued tracks for this room.`
    );
  }

  // Resolve Track from trackPayload
  let track;
  let trackId = null;
  if (typeof trackPayload === 'string' || trackPayload instanceof mongoose.Types.ObjectId) {
    trackId = trackPayload;
  } else if (trackPayload && trackPayload.trackId) {
    trackId = trackPayload.trackId;
  }

  if (trackId) {
    track = await Track.findById(trackId);
  } else if (trackPayload && (trackPayload.title || trackPayload.externalId)) {
    if (trackPayload.externalId && trackPayload.provider) {
      track = await Track.findOne({
        externalId: trackPayload.externalId,
        provider: trackPayload.provider,
      });
    }
    if (!track && trackPayload.title && trackPayload.artist) {
      track = await Track.findOne({
        title: trackPayload.title,
        artist: trackPayload.artist,
      });
    }
    if (!track && trackPayload.title && trackPayload.artist) {
      const extId =
        trackPayload.externalId ||
        `ext_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const prov = trackPayload.provider || 'spotify';
      track = await Track.create({
        title: trackPayload.title,
        artist: trackPayload.artist,
        album: trackPayload.album || 'Single',
        durationMs: trackPayload.durationMs || 180000,
        uri: trackPayload.uri || `${prov}:track:${extId}`,
        externalId: extId,
        provider: prov,
        coverUrl:
          trackPayload.artwork ||
          trackPayload.albumArt ||
          'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=300',
        addedBy: user._id,
      });
    }
  }

  if (!track) {
    throw ApiError.notFound('Track not found to enqueue.');
  }

  // 3. Duplicate check
  const currentTrackId = room.playbackState.currentTrack
    ? (room.playbackState.currentTrack._id || room.playbackState.currentTrack).toString()
    : null;
  const isCurrentlyPlaying = currentTrackId === track._id.toString();
  const isAlreadyInQueue = room.queue.some(
    (q) => (q.track._id || q.track).toString() === track._id.toString()
  );

  if (isCurrentlyPlaying || isAlreadyInQueue) {
    throw ApiError.badRequest('This track is already currently playing or queued in the room.');
  }
  await trackService.retainTrack(track);

  let createdQueueItem = null;

  // If no track is currently playing, set as current track and start
  if (!room.playbackState.currentTrack) {
    room.playbackState.currentTrack = track._id;
    room.playbackState.isPlaying = true;
    room.playbackState.positionMs = 0;
    room.playbackState.seekPosition = 0;
    room.playbackState.startedAt = new Date();
    room.playbackState.startedAtServerTime = Date.now();
    room.playbackState.lastUpdatedAt = new Date();
    room.playbackState.updatedAt = new Date();

    createdQueueItem = await QueueItem.create({
      room: room._id,
      track: track._id,
      addedBy: user._id,
      order: 0,
      status: 'playing',
      playedAt: new Date(),
    });
  } else {
    const queueItemId = new mongoose.Types.ObjectId();
    const newItem = {
      _id: queueItemId,
      track: track._id,
      addedBy: user._id,
      addedAt: new Date(),
      votes: [],
      upvotes: 0,
      downvotes: 0,
      score: 0,
      voteCount: 0,
      isPinned: false,
      order: room.queue.length,
    };
    room.queue.push(newItem);
    createdQueueItem = newItem;

    await QueueItem.create({
      _id: queueItemId,
      room: room._id,
      track: track._id,
      addedBy: user._id,
      order: newItem.order,
      upvotes: 0,
      downvotes: 0,
      score: 0,
      voteCount: 0,
      isPinned: false,
      status: 'queued',
    });
  }

  await room.save();

  const populated = await room.populate([
    { path: 'playbackState.currentTrack' },
    { path: 'queue.track' },
    { path: 'queue.addedBy', select: 'name username avatar' },
  ]);

  // Sockets: queue:item-added, queue:updated (emitted from service)
  if (createdQueueItem) {
    safeBroadcastToRoom(room, 'queue:item-added', {
      item: createdQueueItem,
      track: createdQueueItem.track?.title ? createdQueueItem.track : track,
      addedBy: {
        _id: user._id,
        name: user.name,
        username: user.username,
        avatar: user.avatar,
      },
      score: 0,
    });
  }

  safeBroadcastToRoom(room, 'queue:updated', {
    queue: populated.queue,
    currentTrack: populated.playbackState.currentTrack,
  });

  const foundQueueItem = createdQueueItem
    ? populated.queue.find((q) => q._id.toString() === createdQueueItem._id.toString())
    : null;

  return {
    queueItem: foundQueueItem || createdQueueItem,
    queue: populated.queue,
    currentTrack: populated.playbackState.currentTrack,
  };
};

const importPlaylistToQueue = async (roomId, playlistId, user) => {
  const strId = String(roomId);
  const roomQuery = strId.includes('JAM-') ? { code: strId.toUpperCase() } : { _id: roomId };
  const [room, playlist] = await Promise.all([
    Room.findOne(roomQuery),
    Playlist.findById(playlistId).populate('tracks.track'),
  ]);
  if (!room || !room.isActive) throw ApiError.notFound('Room not found or inactive.');
  if (!playlist) throw ApiError.notFound('Playlist not found.');
  const userRoomRole = await getRoomRole(room, user);
  const isHost = userRoomRole === 'host';
  const isCoHost = userRoomRole === 'co-host';
  const isAdmin = user.role === 'admin';
  if (!userRoomRole && !isAdmin) {
    throw ApiError.forbidden('Join the room before importing a playlist.');
  }
  if (
    !playlist.isPublic &&
    playlist.owner.toString() !== user._id.toString() &&
    !playlist.collaborators.some(
      (collaborator) => collaborator.user.toString() === user._id.toString()
    )
  ) {
    throw ApiError.forbidden('You do not have access to import this private playlist.');
  }
  const queueMode = room.queueMode || room.settings?.queueMode || 'open';
  if (queueMode === 'host-only' && !isHost && !isCoHost && !isAdmin) {
    throw ApiError.forbidden('Only the host or a co-host can import a playlist in host-only mode.');
  }
  if (!room.settings.allowGuestQueue && !isHost && !isCoHost && !isAdmin) {
    throw ApiError.forbidden('Guest queueing has been disabled by the room host.');
  }

  const currentTrackId = room.playbackState.currentTrack
    ? (room.playbackState.currentTrack._id || room.playbackState.currentTrack).toString()
    : null;
  const queuedIds = new Set(room.queue.map((item) => (item.track._id || item.track).toString()));
  const newTrackIds = [];
  for (const playlistItem of playlist.tracks) {
    const track = playlistItem.track;
    if (!track) continue;
    const trackId = track._id.toString();
    if (trackId === currentTrackId || queuedIds.has(trackId)) continue;
    queuedIds.add(trackId);
    newTrackIds.push(trackId);
  }
  if (newTrackIds.length > 100) {
    throw ApiError.badRequest('A maximum of 100 playlist tracks can be imported at once.');
  }
  const perUserLimit = room.settings?.maxQueuePerUser || 10;
  const currentUserQueueCount = room.queue.filter(
    (item) => item.addedBy.toString() === user._id.toString()
  ).length;
  if (
    !isHost &&
    !isCoHost &&
    !isAdmin &&
    currentUserQueueCount + newTrackIds.length > perUserLimit
  ) {
    throw ApiError.badRequest(
      `Import would exceed your per-user queue limit of ${perUserLimit} tracks.`
    );
  }

  const added = [];
  for (const trackId of newTrackIds) {
    const result = await addToQueue(room._id, trackId, user);
    added.push(result.queueItem);
  }
  return {
    playlistId: playlist._id,
    addedCount: added.length,
    skippedCount: playlist.tracks.length - added.length,
    queueItems: added,
  };
};

const saveRoomHistoryAsPlaylist = async (
  roomId,
  { name, description = '', isPublic = false } = {},
  user
) => {
  const strId = String(roomId);
  const roomQuery = strId.includes('JAM-') ? { code: strId.toUpperCase() } : { _id: roomId };
  const room = await Room.findOne(roomQuery).populate('history.track');
  if (!room || !room.isActive) throw ApiError.notFound('Room not found or inactive.');
  const userRoomRole = await getRoomRole(room, user);
  if (!userRoomRole && user.role !== 'admin') {
    throw ApiError.forbidden('Join the room before saving its history as a playlist.');
  }

  const history = [...room.history].reverse().filter((entry) => entry.track);
  if (!history.length) throw ApiError.badRequest('This room has no played tracks to save.');
  if (history.length > 500) {
    throw ApiError.badRequest('Room history exceeds the 500-track playlist limit.');
  }
  const tracks = [];
  for (const [index, entry] of history.entries()) {
    await trackService.retainTrack(entry.track);
    tracks.push({
      track: entry.track._id,
      addedBy: user._id,
      order: index,
      addedAt: entry.playedAt || new Date(),
    });
  }
  const totalDurationMs = history.reduce(
    (total, entry) => total + (entry.track.durationMs || 0),
    0
  );
  const playlist = await Playlist.create({
    name,
    description,
    isPublic,
    owner: user._id,
    tracks,
    totalDurationMs,
  });
  return playlist.populate('tracks.track');
};

/**
 * Remove track from room queue
 * @param {string} roomId
 * @param {string} queueItemId
 * @param {object} user - Authenticated user
 */
const removeFromQueue = async (roomId, queueItemId, user) => {
  const strId = String(roomId);
  const query = strId.includes('JAM-') ? { code: strId.toUpperCase() } : { _id: roomId };
  const room = await Room.findOne(query);
  if (!room || !room.isActive) {
    throw ApiError.notFound('Room not found or inactive.');
  }

  const userIdStr = user._id.toString();
  const userRoomRole = await getRoomRole(room, user);
  const isHost = userRoomRole === 'host';
  const isCoHost = userRoomRole === 'co-host';
  const isAdmin = user.role === 'admin';

  const itemIndex = room.queue.findIndex((q) => q._id.toString() === queueItemId.toString());
  if (itemIndex === -1) {
    throw ApiError.notFound('Queue item not found in queue.');
  }

  const isItemAuthor = room.queue[itemIndex].addedBy.toString() === userIdStr;
  if (!isHost && !isCoHost && !isItemAuthor && !isAdmin) {
    throw ApiError.forbidden(
      'You can only remove tracks you added, or you must be a host/co-host.'
    );
  }

  room.queue.splice(itemIndex, 1);
  await QueueItem.findOneAndUpdate({ _id: queueItemId, room: room._id }, { status: 'skipped' });
  await Vote.deleteMany({
    room: room._id,
    $or: [{ queueItem: queueItemId }, { item: queueItemId }],
  });

  await room.save();

  const populated = await room.populate([
    { path: 'queue.track' },
    { path: 'queue.addedBy', select: 'name username avatar' },
  ]);

  // Sockets: queue:item-removed, queue:updated (emitted from service)
  safeBroadcastToRoom(room, 'queue:item-removed', {
    itemId: queueItemId,
    removedBy: user._id,
  });
  safeBroadcastToRoom(room, 'queue:updated', { queue: populated.queue });

  return { queue: populated.queue };
};

/**
 * Vote / Upvote / Downvote a queue item
 * @param {string} roomId
 * @param {string} queueItemId
 * @param {number|string} [value=1] - 1 or -1
 * @param {object} user - Authenticated user
 */
const voteQueueItem = async (roomId, queueItemId, value, user) => {
  const parsedValue = value === undefined ? 1 : Number(value);
  if (parsedValue !== 1 && parsedValue !== -1) {
    throw ApiError.badRequest('Vote value must be 1 (upvote) or -1 (downvote).');
  }

  const strId = String(roomId);
  const query = strId.includes('JAM-') ? { code: strId.toUpperCase() } : { _id: roomId };
  const room = await Room.findOne(query);
  if (!room || !room.isActive) {
    throw ApiError.notFound('Room not found or inactive.');
  }

  const queueItem = room.queue.id(queueItemId);
  if (!queueItem) {
    throw ApiError.notFound('Queue item not found.');
  }

  const userIdStr = user._id.toString();
  if (!(await getRoomRole(room, user))) {
    throw ApiError.forbidden('Join the room before voting on its queue.');
  }

  // Cannot vote own track check (optional, configurable via room settings)
  if (room.settings?.allowSelfVoting === false && queueItem.addedBy.toString() === userIdStr) {
    throw ApiError.badRequest('You cannot vote for your own submitted track.');
  }

  const transition = await transitionQueueVote(room, queueItem, user, parsedValue);
  const updatedQueueItem = await applyQueueVoteDelta(
    room,
    queueItem,
    user._id,
    transition.oldValue,
    transition.newValue
  );

  // Auto-skip if downvotes exceed threshold % of listeners
  const persistedParticipantCount = await RoomParticipant.countDocuments({
    room: room._id,
    isActive: true,
  });
  const activeListenersCount = Math.max(persistedParticipantCount || room.participants.length, 1);
  const thresholdRatio =
    room.settings?.downvoteSkipThreshold ?? room.settings?.voteToSkipThreshold ?? 0.5;
  const requiredDownvotes = Math.ceil(activeListenersCount * thresholdRatio);

  if (updatedQueueItem.downvotes >= requiredDownvotes && updatedQueueItem.downvotes > 0) {
    await QueueItem.updateOne(
      { _id: queueItem._id, room: room._id, status: 'queued' },
      { $set: { status: 'skipped' } }
    );
    await Room.updateOne({ _id: room._id }, { $pull: { queue: { _id: queueItem._id } } });
    await Vote.deleteMany({
      room: room._id,
      $or: [{ queueItem: queueItemId }, { item: queueItemId }],
    });
    const updatedRoom = await Room.findById(room._id)
      .populate('queue.track')
      .populate('queue.addedBy', 'name username avatar');

    safeBroadcastToRoom(updatedRoom, 'queue:vote-updated', {
      itemId: queueItem._id,
      score: updatedQueueItem.score,
      upvotes: updatedQueueItem.upvotes,
      downvotes: updatedQueueItem.downvotes,
      voteCount: updatedQueueItem.voteCount,
      hasVoted: transition.hasVoted,
      userVote: transition.userVote,
      userId: user._id,
      autoSkipped: true,
    });
    safeBroadcastToRoom(updatedRoom, 'queue:item-removed', {
      itemId: queueItemId,
      reason: 'downvote_threshold_exceeded',
    });
    safeBroadcastToRoom(updatedRoom, 'queue:updated', { queue: updatedRoom.queue });

    return {
      autoSkipped: true,
      hasVoted: transition.hasVoted,
      userVote: transition.userVote,
      voteCount: updatedQueueItem.voteCount,
      score: updatedQueueItem.score,
      upvotes: updatedQueueItem.upvotes,
      downvotes: updatedQueueItem.downvotes,
      queue: updatedRoom.queue,
      message: 'Track auto-skipped due to downvote threshold.',
    };
  }

  const updatedRoom = await Room.findById(room._id)
    .populate('queue.track')
    .populate('queue.addedBy', 'name username avatar');
  const populatedQueue = sortQueueItems(updatedRoom.queue, room.settings?.queueOrderMode);

  // Socket events are emitted here so REST and socket votes share the same behavior.
  safeBroadcastToRoom(updatedRoom, 'queue:vote-updated', {
    itemId: queueItem._id,
    score: updatedQueueItem.score,
    upvotes: updatedQueueItem.upvotes,
    downvotes: updatedQueueItem.downvotes,
    voteCount: updatedQueueItem.voteCount,
    hasVoted: transition.hasVoted,
    userVote: transition.userVote,
    userId: user._id,
  });
  safeBroadcastToRoom(updatedRoom, 'queue:updated', { queue: populatedQueue });

  return {
    hasVoted: transition.hasVoted,
    userVote: transition.userVote,
    voteCount: updatedQueueItem.voteCount,
    score: updatedQueueItem.score,
    upvotes: updatedQueueItem.upvotes,
    downvotes: updatedQueueItem.downvotes,
    queue: populatedQueue,
  };
};

/**
 * Remove user's vote on queue item.
 */
const removeVote = async (roomId, queueItemId, user) => {
  const strId = String(roomId);
  const query = strId.includes('JAM-') ? { code: strId.toUpperCase() } : { _id: roomId };
  const room = await Room.findOne(query);
  if (!room || !room.isActive) {
    throw ApiError.notFound('Room not found or inactive.');
  }

  const queueItem = room.queue.id(queueItemId);
  if (!queueItem) {
    throw ApiError.notFound('Queue item not found in this room.');
  }
  if (!(await getRoomRole(room, user))) {
    throw ApiError.forbidden('Join the room before removing your vote.');
  }

  const transition = await transitionQueueVote(room, queueItem, user, null, true);
  if (!transition) {
    throw ApiError.notFound('You have not voted on this queue item.');
  }
  const updatedQueueItem = await applyQueueVoteDelta(
    room,
    queueItem,
    user._id,
    transition.oldValue,
    transition.newValue
  );
  const updatedRoom = await Room.findById(room._id)
    .populate('queue.track')
    .populate('queue.addedBy', 'name username avatar');
  const populatedQueue = sortQueueItems(updatedRoom.queue, room.settings?.queueOrderMode);

  safeBroadcastToRoom(updatedRoom, 'queue:vote-updated', {
    itemId: queueItem._id,
    score: updatedQueueItem.score,
    upvotes: updatedQueueItem.upvotes,
    downvotes: updatedQueueItem.downvotes,
    voteCount: updatedQueueItem.voteCount,
    hasVoted: false,
    userVote: null,
    userId: user._id,
  });
  safeBroadcastToRoom(updatedRoom, 'queue:updated', { queue: populatedQueue });

  return {
    itemId: queueItem._id,
    score: updatedQueueItem.score,
    upvotes: updatedQueueItem.upvotes,
    downvotes: updatedQueueItem.downvotes,
    voteCount: updatedQueueItem.voteCount,
    queue: populatedQueue,
  };
};

/**
 * Reorder or pin/skip queue item (Host / Co-Host override)
 * @param {string} roomId
 * @param {object} options - { itemId, newPosition, isPinned, pin, skip }
 * @param {object} user - Authenticated user
 */
const reorderQueue = async (roomId, options, user) => {
  const strId = String(roomId);
  const query = strId.includes('JAM-') ? { code: strId.toUpperCase() } : { _id: roomId };
  const room = await Room.findOne(query);
  if (!room || !room.isActive) {
    throw ApiError.notFound('Room not found or inactive.');
  }

  const userRoomRole = await getRoomRole(room, user);
  const isHost = userRoomRole === 'host';
  const isCoHost = userRoomRole === 'co-host';

  if (!isHost && !isCoHost && user.role !== 'admin') {
    throw ApiError.forbidden('Only host or co-host can reorder or pin tracks in the queue.');
  }

  const { itemId, newPosition, isPinned, pin, skip } = options || {};
  if (!itemId) {
    throw ApiError.badRequest('itemId is required for queue reordering.');
  }

  const queueItem = room.queue.id(itemId);
  if (!queueItem) {
    throw ApiError.notFound('Queue item not found in room queue.');
  }

  if (skip === true) {
    const itemIndex = room.queue.findIndex((q) => q._id.toString() === itemId.toString());
    if (itemIndex > -1) {
      room.queue.splice(itemIndex, 1);
    }
    await QueueItem.findOneAndUpdate({ _id: itemId, room: room._id }, { status: 'skipped' });
    await Vote.deleteMany({ room: room._id, $or: [{ queueItem: itemId }, { item: itemId }] });
    await room.save();

    const populated = await room.populate([
      { path: 'queue.track' },
      { path: 'queue.addedBy', select: 'name username avatar' },
    ]);

    safeBroadcastToRoom(room, 'queue:item-removed', { itemId, reason: 'host_skip' });
    safeBroadcastToRoom(room, 'queue:updated', { queue: populated.queue });

    return { queue: populated.queue };
  }

  if (pin !== undefined || isPinned !== undefined) {
    const pinVal = pin !== undefined ? Boolean(pin) : Boolean(isPinned);
    queueItem.isPinned = pinVal;
    await QueueItem.findByIdAndUpdate(itemId, { isPinned: pinVal });
  }

  if (newPosition !== undefined && newPosition !== null) {
    const currentIndex = room.queue.findIndex((q) => q._id.toString() === itemId.toString());
    if (currentIndex > -1) {
      const targetIndex = Math.max(0, Math.min(parseInt(newPosition, 10), room.queue.length - 1));
      const [itemToMove] = room.queue.splice(currentIndex, 1);
      room.queue.splice(targetIndex, 0, itemToMove);
      room.settings.queueOrderMode = 'manual';
      room.queue.forEach((item, index) => {
        item.order = index;
      });
      await QueueItem.bulkWrite(
        room.queue.map((item, index) => ({
          updateOne: {
            filter: { _id: item._id, room: room._id },
            update: { $set: { order: index } },
          },
        }))
      );
    }
  }

  await room.save();

  const populated = await room.populate([
    { path: 'queue.track' },
    { path: 'queue.addedBy', select: 'name username avatar' },
  ]);

  const orderedQueue = sortQueueItems(populated.queue, room.settings?.queueOrderMode);
  safeBroadcastToRoom(room, 'queue:reordered', {
    queue: orderedQueue,
    reorderedBy: user._id,
  });
  safeBroadcastToRoom(room, 'queue:updated', { queue: orderedQueue });

  return { queue: orderedQueue };
};

/**
 * Vote to skip current track
 * @param {string} roomId
 * @param {object} user - Authenticated user
 */
const voteToSkip = async (roomId, user) => {
  const identifier = String(roomId);
  const query = identifier.includes('JAM-') ? { code: identifier.toUpperCase() } : { _id: roomId };
  const room = await Room.findOne(query).populate('playbackState.currentTrack');
  if (!room || !room.isActive || !room.playbackState.currentTrack) {
    throw ApiError.badRequest('No track is currently playing in this room.');
  }
  if (!(await getRoomRole(room, user))) {
    throw ApiError.forbidden('Join the room before voting to skip.');
  }

  const userIdStr = user._id.toString();
  const alreadyVoted = room.skipVotes.some((v) => v.toString() === userIdStr);
  if (!alreadyVoted) {
    room.skipVotes.push(user._id);
  }

  const activeParticipantsCount = Math.max(
    (await RoomParticipant.countDocuments({ room: room._id, isActive: true })) ||
      room.participants.length,
    1
  );
  const requiredVotes = Math.ceil(
    activeParticipantsCount * (room.settings.voteToSkipThreshold ?? 0.5)
  );
  const currentVotes = room.skipVotes.length;

  let skipped = false;
  if (currentVotes >= requiredVotes) {
    // Threshold reached: execute next track via system bypass
    skipped = true;
    await updatePlayback(roomId, 'next', {}, user, { isSystem: true });
  } else {
    await room.save();
    safeBroadcast(room.code, 'playback:skip_vote_updated', {
      currentVotes,
      requiredVotes,
    });
  }

  return {
    skipped,
    currentVotes: room.skipVotes.length,
    requiredVotes,
  };
};

/**
 * Update participant role (host can promote listener to co-host or demote)
 * @param {string} roomId
 * @param {string} targetUserId
 * @param {'co-host'|'listener'} newRole
 * @param {object} user - Authenticated user
 */
const updateParticipantRole = async (roomId, targetUserId, newRole, user) => {
  const room = await Room.findById(roomId);
  if (!room) {
    throw ApiError.notFound('Room not found.');
  }

  if (room.host.toString() !== user._id.toString()) {
    throw ApiError.forbidden('Only the room host can change participant roles.');
  }

  if (targetUserId.toString() === room.host.toString()) {
    throw ApiError.badRequest('Cannot change role of primary room host. Use transferHost instead.');
  }

  const participant = room.participants.find((p) => p.user.toString() === targetUserId.toString());

  if (!participant) {
    throw ApiError.notFound('Participant not found in this room.');
  }

  participant.role = newRole;
  await room.save();

  safeBroadcast(room.code, 'room:participant_role_updated', {
    targetUserId,
    newRole,
  });

  return participant;
};

/**
 * Transfer room ownership to another participant
 * @param {string} roomId
 * @param {string} newHostId
 * @param {object} user - Authenticated user
 */
const transferHost = async (roomId, newHostId, user) => {
  const room = await Room.findById(roomId);
  if (!room) {
    throw ApiError.notFound('Room not found.');
  }

  if (room.host.toString() !== user._id.toString()) {
    throw ApiError.forbidden('Only the room host can transfer ownership.');
  }

  const targetParticipant = room.participants.find(
    (p) => p.user.toString() === newHostId.toString()
  );

  if (!targetParticipant) {
    throw ApiError.badRequest('New host must already be an active participant in the room.');
  }

  // Old host becomes co-host
  const oldHostParticipant = room.participants.find(
    (p) => p.user.toString() === user._id.toString()
  );
  if (oldHostParticipant) {
    oldHostParticipant.role = 'co-host';
  }

  targetParticipant.role = 'host';
  room.host = newHostId;
  await room.save();

  safeBroadcast(room.code, 'room:host_transferred', {
    previousHostId: user._id,
    newHostId,
  });

  return { message: 'Host privileges transferred successfully.', newHostId };
};

module.exports = {
  createRoom,
  listRooms,
  getRoomDetails,
  updateRoom,
  closeRoom,
  joinRoom,
  leaveRoom,
  updatePlayback,
  getRoomState,
  getQueue,
  addToQueue,
  importPlaylistToQueue,
  saveRoomHistoryAsPlaylist,
  removeFromQueue,
  voteQueueItem,
  removeVote,
  reorderQueue,
  voteToSkip,
  updateParticipantRole,
  transferHost,
  safeBroadcastToRoom,
  safeBroadcast,
};
