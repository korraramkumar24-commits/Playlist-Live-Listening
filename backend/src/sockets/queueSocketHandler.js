const Room = require('../models/Room');
const roomService = require('../services/roomService');
const syncEngine = require('../services/syncEngine');
const logger = require('../utils/logger');

/**
 * Handle real-time collaborative queue socket events
 * @param {import('socket.io').Server} io
 * @param {import('socket.io').Socket} socket
 */
const registerQueueHandlers = (io, socket) => {
  const resolveRoom = async (data) => {
    const identifier =
      data?.roomId || data?.roomCode || data?.code || socket.activeRoomId || socket.activeRoomCode;
    if (!identifier) return null;
    const strId = String(identifier);
    const query = strId.includes('JAM-')
      ? { $or: [{ code: strId.toUpperCase() }, { inviteCode: strId.toUpperCase() }] }
      : { _id: identifier };
    return Room.findOne(query);
  };

  const rejectNonMember = (room, callback) => {
    if (syncEngine.isSocketPresent(socket, room._id)) return false;
    if (callback) {
      callback({
        success: false,
        message: 'Join the room before using its queue.',
        statusCode: 403,
      });
    }
    return true;
  };

  /**
   * Add song to queue
   * data: { roomId/roomCode, trackId, title, artist, ... }
   */
  socket.on('queue:add', async (data, callback) => {
    try {
      const room = await resolveRoom(data);
      if (!room || !room.isActive) {
        if (callback) callback({ success: false, message: 'Room not found or inactive' });
        return;
      }
      if (rejectNonMember(room, callback)) return;

      const trackPayload = data.trackId ? data.trackId : data;
      const result = await roomService.addToQueue(room._id, trackPayload, socket.user);
      if (callback) callback({ success: true, ...result });
    } catch (err) {
      logger.warn(`queue:add error: ${err.message}`);
      if (callback) callback({ success: false, message: err.message });
    }
  });

  /**
   * Remove track from queue
   * data: { roomId/roomCode, itemId/queueItemId }
   */
  socket.on('queue:remove', async (data, callback) => {
    try {
      const room = await resolveRoom(data);
      if (!room || !room.isActive) {
        if (callback) callback({ success: false, message: 'Room not found or inactive' });
        return;
      }
      if (rejectNonMember(room, callback)) return;

      const itemId = data?.itemId || data?.queueItemId;
      if (!itemId) {
        if (callback) callback({ success: false, message: 'itemId is required' });
        return;
      }

      const result = await roomService.removeFromQueue(room._id, itemId, socket.user);
      if (callback) callback({ success: true, ...result });
    } catch (err) {
      logger.warn(`queue:remove error: ${err.message}`);
      if (callback) callback({ success: false, message: err.message });
    }
  });

  /**
   * Vote / Upvote / Downvote queue track
   * data: { roomId/roomCode, itemId/queueItemId, value: 1|-1 }
   */
  socket.on('queue:vote', async (data, callback) => {
    try {
      const room = await resolveRoom(data);
      if (!room || !room.isActive) {
        if (callback) callback({ success: false, message: 'Room not found or inactive' });
        return;
      }
      if (rejectNonMember(room, callback)) return;

      const itemId = data?.itemId || data?.queueItemId;
      if (!itemId) {
        if (callback) callback({ success: false, message: 'itemId is required' });
        return;
      }

      const result = await roomService.voteQueueItem(room._id, itemId, data.value, socket.user);
      if (callback) callback({ success: true, ...result });
    } catch (err) {
      if (callback) callback({ success: false, message: err.message });
    }
  });

  /**
   * Remove vote on queue track
   * data: { roomId/roomCode, itemId/queueItemId }
   */
  socket.on('queue:vote:remove', async (data, callback) => {
    try {
      const room = await resolveRoom(data);
      if (!room || !room.isActive) {
        if (callback) callback({ success: false, message: 'Room not found or inactive' });
        return;
      }
      if (rejectNonMember(room, callback)) return;

      const itemId = data?.itemId || data?.queueItemId;
      if (!itemId) {
        if (callback) callback({ success: false, message: 'itemId is required' });
        return;
      }

      const result = await roomService.removeVote(room._id, itemId, socket.user);
      if (callback) callback({ success: true, ...result });
    } catch (err) {
      if (callback) callback({ success: false, message: err.message });
    }
  });

  /**
   * Reorder or pin/skip queue item
   * data: { roomId/roomCode, itemId, newPosition, isPinned, pin, skip }
   */
  socket.on('queue:reorder', async (data, callback) => {
    try {
      const room = await resolveRoom(data);
      if (!room || !room.isActive) {
        if (callback) callback({ success: false, message: 'Room not found or inactive' });
        return;
      }
      if (rejectNonMember(room, callback)) return;

      const result = await roomService.reorderQueue(room._id, data, socket.user);
      if (callback) callback({ success: true, ...result });
    } catch (err) {
      if (callback) callback({ success: false, message: err.message });
    }
  });

  /**
   * Vote to skip current track
   * data: { roomCode/roomId }
   */
  socket.on('queue:skip_vote', async (data, callback) => {
    try {
      const room = await resolveRoom(data);
      if (!room) {
        if (callback) callback({ success: false, message: 'Room not found' });
        return;
      }
      if (!room.isActive) {
        if (callback) callback({ success: false, message: 'Room not found or inactive' });
        return;
      }
      if (rejectNonMember(room, callback)) return;

      const result = await roomService.voteToSkip(room._id, socket.user);
      if (callback) callback({ success: true, ...result });
    } catch (err) {
      if (callback) callback({ success: false, message: err.message });
    }
  });
};

module.exports = registerQueueHandlers;
