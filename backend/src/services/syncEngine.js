const Room = require('../models/Room');
const RoomParticipant = require('../models/RoomParticipant');
const { closeActiveSessions } = require('./listenSessionService');
const logger = require('../utils/logger');
const {
  addPresenceSocket,
  refreshPresenceSocket,
  removePresenceSocket,
  getRoomPresence,
} = require('../config/redis');

// In-memory presence map: roomId -> Map<userId, { socketIds, user, role, joinedAt, lastPing }>
const activeParticipantsMap = new Map();

// Map from socketId -> { userId, roomId, role }
const socketToUserMap = new Map();

// Active host-disconnect grace period timers: roomId -> NodeJS.Timeout
const hostDisconnectTimers = new Map();

// Sync engine interval reference
let driftInterval = null;

/**
 * Register presence when a socket client joins a room
 * @param {string} roomId
 * @param {import('socket.io').Socket} socket
 * @param {object} user
 * @param {string} role
 */
const registerSocketPresence = async (roomId, socket, user, role = 'listener') => {
  const roomIdStr = roomId.toString();
  const userIdStr = user._id.toString();

  if (!activeParticipantsMap.has(roomIdStr)) {
    activeParticipantsMap.set(roomIdStr, new Map());
  }

  const roomParticipants = activeParticipantsMap.get(roomIdStr);
  const participant = roomParticipants.get(userIdStr) || {
    socketIds: new Set(),
    user: {
      _id: user._id,
      name: user.name,
      username: user.username,
      avatar: user.avatar,
    },
    role,
    joinedAt: new Date(),
  };
  participant.socketIds.add(socket.id);
  participant.role = role;
  participant.lastPing = Date.now();
  roomParticipants.set(userIdStr, participant);

  socketToUserMap.set(socket.id, {
    userId: userIdStr,
    roomId: roomIdStr,
    role,
  });

  await addPresenceSocket(roomIdStr, userIdStr, socket.id);
  clearInterval(socket.data.presenceRefreshInterval);
  if (process.env.REDIS_URL) {
    socket.data.presenceRefreshInterval = setInterval(() => {
      refreshPresenceSocket(roomIdStr, userIdStr, socket.id).catch((error) =>
        logger.error(`Redis presence refresh failed: ${error.message}`)
      );
    }, 30000);
    socket.data.presenceRefreshInterval.unref();
  }

  // If host was in a disconnect grace period, cancel the timeout
  if (role === 'host' && hostDisconnectTimers.has(roomIdStr)) {
    clearTimeout(hostDisconnectTimers.get(roomIdStr));
    hostDisconnectTimers.delete(roomIdStr);
    logger.info(`Host reconnected to room [${roomIdStr}] within grace period.`);
  }
};

const isSocketPresent = (socket, roomId) => {
  const session = socketToUserMap.get(socket.id);
  return Boolean(
    session &&
    session.roomId === roomId.toString() &&
    session.userId === socket.user?._id.toString()
  );
};

const removeSocketPresence = async (socket, io, { handleHostDisconnect = false } = {}) => {
  const session = socketToUserMap.get(socket.id);
  if (!session) return;

  const { userId, roomId, role } = session;
  socketToUserMap.delete(socket.id);
  clearInterval(socket.data.presenceRefreshInterval);
  socket.data.presenceRefreshInterval = null;

  const roomParticipants = activeParticipantsMap.get(roomId);
  const participant = roomParticipants?.get(userId);
  participant?.socketIds.delete(socket.id);
  const sharedPresence = await removePresenceSocket(roomId, userId, socket.id);
  const userStillPresent = sharedPresence?.userStillPresent ?? Boolean(participant?.socketIds.size);

  if (!userStillPresent) {
    roomParticipants?.delete(userId);
    if (roomParticipants?.size === 0) activeParticipantsMap.delete(roomId);

    await RoomParticipant.findOneAndUpdate(
      { room: roomId, user: userId },
      { isActive: false, socketId: null, lastActiveAt: new Date() }
    );
    await closeActiveSessions(userId, roomId);

    const remainingCount =
      sharedPresence?.participantCount ?? activeParticipantsMap.get(roomId)?.size ?? 0;
    if (io) {
      io.to(`room:${roomId}`).emit('participant:left', {
        userId,
        participantCount: remainingCount,
      });
      io.to(`room:${roomId}`).emit('room:user_left', { userId, participantCount: remainingCount });
    }
  } else {
    if (participant && participant.socketIds.size === 0) {
      roomParticipants?.delete(userId);
      if (roomParticipants?.size === 0) activeParticipantsMap.delete(roomId);
    }
    const update = { isActive: true, lastActiveAt: new Date() };
    if (participant?.socketIds.size) {
      update.socketId = Array.from(participant.socketIds).at(-1);
    }
    await RoomParticipant.findOneAndUpdate({ room: roomId, user: userId }, update);
  }

  if (handleHostDisconnect && !userStillPresent && role === 'host') {
    return startHostDisconnectGracePeriod(roomId, userId, io);
  }
  return { userStillPresent };
};

/**
 * Get active in-memory participants for a room
 * @param {string} roomId
 * @returns {Array}
 */
const getActiveParticipants = (roomId) => {
  const roomIdStr = roomId.toString();
  const roomParticipants = activeParticipantsMap.get(roomIdStr);
  if (!roomParticipants) return [];
  return Array.from(roomParticipants.values());
};

/**
 * Handle socket disconnect: presence cleanup and host-disconnect grace period
 * @param {import('socket.io').Socket} socket
 * @param {import('socket.io').Server} io
 */
const startHostDisconnectGracePeriod = (roomId, userId, io) => {
  if (hostDisconnectTimers.has(roomId)) clearTimeout(hostDisconnectTimers.get(roomId));
  logger.warn(`Host [${userId}] disconnected from room [${roomId}]. Grace period started (15s).`);

  const timeout = setTimeout(async () => {
    hostDisconnectTimers.delete(roomId);
    try {
      const room = await Room.findById(roomId);
      if (!room || !room.isActive) return;

      // Check if host has reconnected in the meantime
      const currentParticipants = activeParticipantsMap.get(roomId);
      const presence = await getRoomPresence(roomId);
      const onlineUserIds =
        presence?.activeUserIds || Array.from(currentParticipants?.keys() || []);
      const hostStillActive = onlineUserIds.includes(userId);
      if (hostStillActive) return;

      logger.info(`Host grace period expired for room [${roomId}]. Re-evaluating room leadership.`);

      // Find active co-host or oldest active participant
      const coHostParticipant = await RoomParticipant.findOne({
        room: room._id,
        role: 'co-host',
        isActive: true,
        user: { $in: onlineUserIds },
      });

      const fallbackParticipant =
        coHostParticipant ||
        (await RoomParticipant.findOne({
          room: room._id,
          isActive: true,
          $and: [{ user: { $ne: room.host } }, { user: { $in: onlineUserIds } }],
        }).sort({ createdAt: 1 }));

      if (fallbackParticipant) {
        room.host = fallbackParticipant.user;
        fallbackParticipant.role = 'host';
        const embeddedHost = room.participants.find(
          (item) => item.user.toString() === fallbackParticipant.user.toString()
        );
        if (embeddedHost) embeddedHost.role = 'host';
        await fallbackParticipant.save();
        await room.save();

        logger.info(`Promoted user [${fallbackParticipant.user}] to host of room [${roomId}].`);

        if (io) {
          io.to(`room:${roomId}`).emit('room:host_transferred', {
            previousHostId: userId,
            newHostId: fallbackParticipant.user,
            reason: 'Previous host disconnected and grace period expired.',
          });
        }
      } else if (onlineUserIds.length === 0) {
        // No active participants: pause playback to prevent runaway stream
        if (room.playbackState.isPlaying) {
          const trackDuration = room.playbackState.currentTrack?.durationMs;
          const currentMs = room.getAuthoritativePositionMs(trackDuration);
          room.playbackState.positionMs = currentMs;
          room.playbackState.seekPosition = currentMs / 1000;
          room.playbackState.isPlaying = false;
          room.playbackState.startedAtServerTime = null;
          await room.save();

          if (io) {
            io.to(`room:${roomId}`).emit('playback:update', {
              action: 'pause',
              isPlaying: false,
              positionMs: currentMs,
              serverTime: Date.now(),
              reason: 'All hosts disconnected. Playback paused.',
            });
          }
        }
      }
    } catch (err) {
      logger.error(`Error during host disconnect grace period resolution: ${err.message}`);
    }
  }, 15000); // 15s grace period

  hostDisconnectTimers.set(roomId, timeout);
};

const handleSocketDisconnect = (socket, io) =>
  removeSocketPresence(socket, io, { handleHostDisconnect: true }).catch((err) =>
    logger.warn(`Socket presence cleanup failed: ${err.message}`)
  );

const handleSocketLeave = (socket) => removeSocketPresence(socket, null);

/**
 * Start background drift correction broadcast (every ~5s) and auto-advance
 * @param {import('socket.io').Server} io
 */
const startSyncEngine = (_io) => {
  if (driftInterval) return;

  let isSyncing = false;
  driftInterval = setInterval(async () => {
    if (isSyncing) return;
    isSyncing = true;
    try {
      // Find all active rooms with playing audio
      const activePlayingRooms = await Room.find({
        isActive: true,
        'playbackState.isPlaying': true,
      }).populate('playbackState.currentTrack');

      for (const room of activePlayingRooms) {
        const track = room.playbackState.currentTrack;
        const trackDurationMs = track?.durationMs || 0;
        const currentPosMs = room.getAuthoritativePositionMs(trackDurationMs);

        // Check for Auto-Advance condition: track reached its end
        if (trackDurationMs > 0 && currentPosMs >= trackDurationMs) {
          logger.info(`Track completed in room [${room.code}]. Auto-advancing to next queue item.`);
          const roomService = require('./roomService');
          await roomService.updatePlayback(
            room._id,
            'next',
            {},
            { _id: room.host },
            { isSystem: true }
          );
        } else {
          // Broadcast periodic drift correction to room channel
          const syncPayload = {
            action: 'drift_correction',
            isPlaying: true,
            positionMs: currentPosMs,
            seekPosition: currentPosMs / 1000,
            startedAtServerTime: room.playbackState.startedAtServerTime,
            serverTime: Date.now(),
            currentTrack: room.playbackState.currentTrack,
          };

          const roomService = require('./roomService');
          roomService.safeBroadcastToRoom(room, 'playback:update', syncPayload);
        }
      }
    } catch (err) {
      logger.error(`Error in syncEngine drift correction cycle: ${err.message}`);
    } finally {
      isSyncing = false;
    }
  }, 5000); // Run every 5 seconds
  driftInterval.unref();

  logger.info('Live Listening Drift Correction & Auto-Advance Engine started (5000ms cycle).');
};

/**
 * Stop background sync engine
 */
const stopSyncEngine = () => {
  if (driftInterval) {
    clearInterval(driftInterval);
    driftInterval = null;
    logger.info('Live Listening Drift Correction Engine stopped.');
  }

  for (const timer of hostDisconnectTimers.values()) {
    clearTimeout(timer);
  }
  hostDisconnectTimers.clear();
};

module.exports = {
  registerSocketPresence,
  getActiveParticipants,
  isSocketPresent,
  handleSocketLeave,
  handleSocketDisconnect,
  startSyncEngine,
  stopSyncEngine,
};
