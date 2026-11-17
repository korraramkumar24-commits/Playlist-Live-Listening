const Room = require('../models/Room');
const RoomParticipant = require('../models/RoomParticipant');
const roomService = require('../services/roomService');
const syncEngine = require('../services/syncEngine');
const logger = require('../utils/logger');

/**
 * Handle authoritative playback synchronization & clock sync over Socket.io
 * @param {import('socket.io').Server} io
 * @param {import('socket.io').Socket} socket
 */
const registerPlaybackHandlers = (io, socket) => {
  /**
   * Playback control command from Host / Co-Host
   * Event names: playback:control and playback:command
   * data: { roomId?: string, roomCode?: string, action: 'play'|'pause'|'seek'|'skip'|'next'|'previous', positionMs?: number, position?: number }
   */
  const handlePlaybackControl = async (data, callback) => {
    try {
      const roomIdentifier =
        data?.roomId ||
        data?.roomCode ||
        data?.code ||
        socket.activeRoomId ||
        socket.activeRoomCode;
      const { action, positionMs, position } = data || {};

      if (!roomIdentifier || !action) {
        const msg = 'roomId (or roomCode) and action are required for playback:control';
        if (callback) callback({ success: false, message: msg });
        return;
      }

      const strId = String(roomIdentifier);
      const query = strId.includes('JAM-')
        ? { $or: [{ code: strId.toUpperCase() }, { inviteCode: strId.toUpperCase() }] }
        : { _id: roomIdentifier };

      const room = await Room.findOne(query);
      if (!room || !room.isActive) {
        if (callback) callback({ success: false, message: 'Room not found or inactive' });
        return;
      }

      if (!syncEngine.isSocketPresent(socket, room._id)) {
        const errMsg = 'Join the room before sending playback controls.';
        if (callback) callback({ success: false, message: errMsg, statusCode: 403 });
        return;
      }

      // Socket Auth & Role Check on every control event
      const userIdStr = socket.user._id.toString();
      const isHost = room.host.toString() === userIdStr;

      let isCoHost = false;
      if (!isHost) {
        const participant = await RoomParticipant.findOne({
          room: room._id,
          user: socket.user._id,
          isActive: true,
        });
        isCoHost = participant && participant.role === 'co-host';
      }

      if (!isHost && !isCoHost) {
        const errMsg = 'Forbidden: Only the room host or a co-host can control playback.';
        socket.emit('error', { message: errMsg, statusCode: 403 });
        if (callback) callback({ success: false, message: errMsg, statusCode: 403 });
        return;
      }

      // Delegate to authoritative roomService
      const result = await roomService.updatePlayback(
        room._id,
        action,
        { positionMs, position },
        socket.user
      );

      if (callback) {
        callback({ success: true, playbackState: result.playbackState });
      }
    } catch (err) {
      logger.warn(`Playback control error: ${err.message}`);
      if (callback) callback({ success: false, message: err.message });
    }
  };

  socket.on('playback:control', handlePlaybackControl);
  socket.on('playback:command', handlePlaybackControl);

  /**
   * Clock synchronization ping
   * Used by clients to compute NTP-style clock offset and round-trip latency
   * client -> server: sync:ping { clientTime: number }
   * server -> client: sync:pong { serverTime: number, clientTime: number }
   */
  socket.on('sync:ping', (data, callback) => {
    const serverTime = Date.now();
    const clientTime = data?.clientTime || null;

    const pongPayload = {
      serverTime,
      serverTimestamp: serverTime,
      clientTime,
    };

    socket.emit('sync:pong', pongPayload);
    if (callback) {
      callback(pongPayload);
    }
  });

  /**
   * Client requests full room state snapshot (e.g. late-joiners or reconnection)
   * client -> server: sync:request-state { roomId?: string, roomCode?: string }
   * server -> client: room:state
   */
  socket.on('sync:request-state', async (data, callback) => {
    try {
      const roomIdentifier =
        data?.roomId || data?.roomCode || socket.activeRoomId || socket.activeRoomCode;

      if (!roomIdentifier) {
        if (callback) callback({ success: false, message: 'roomId is required' });
        return;
      }

      if (!socket.activeRoomId || !syncEngine.isSocketPresent(socket, socket.activeRoomId)) {
        if (callback)
          callback({ success: false, message: 'Join the room before requesting state.' });
        return;
      }

      const activeRoomId = String(socket.activeRoomId);
      const requestedRoomId = String(roomIdentifier);
      if (
        requestedRoomId !== activeRoomId &&
        requestedRoomId.toUpperCase() !== String(socket.activeRoomCode).toUpperCase()
      ) {
        if (callback)
          callback({ success: false, message: 'Join the room before requesting state.' });
        return;
      }

      const state = await roomService.getRoomState(roomIdentifier, socket.user._id);

      socket.emit('room:state', state);

      if (callback) {
        callback({ success: true, state });
      }
    } catch (err) {
      if (callback) callback({ success: false, message: err.message });
    }
  });

  /**
   * Backwards-compatible playback:request_sync alias
   */
  socket.on('playback:request_sync', async (data, callback) => {
    try {
      const roomIdentifier =
        data?.roomCode || data?.roomId || socket.activeRoomCode || socket.activeRoomId;
      if (!roomIdentifier) return;
      if (!socket.activeRoomId || !syncEngine.isSocketPresent(socket, socket.activeRoomId)) {
        if (callback)
          callback({ success: false, message: 'Join the room before requesting sync.' });
        return;
      }

      const requestedRoomId = String(roomIdentifier);
      if (
        requestedRoomId !== String(socket.activeRoomId) &&
        requestedRoomId.toUpperCase() !== String(socket.activeRoomCode).toUpperCase()
      ) {
        if (callback)
          callback({ success: false, message: 'Join the room before requesting sync.' });
        return;
      }

      const state = await roomService.getRoomState(roomIdentifier, socket.user._id);
      socket.emit('playback:sync', state);
      if (callback) callback({ success: true, playbackState: state });
    } catch (err) {
      if (callback) callback({ success: false, message: err.message });
    }
  });
};

module.exports = registerPlaybackHandlers;
