const Room = require('../models/Room');
const RoomParticipant = require('../models/RoomParticipant');
const roomService = require('../services/roomService');
const syncEngine = require('../services/syncEngine');
const logger = require('../utils/logger');
const listenSessionService = require('../services/listenSessionService');

/**
 * Handle room presence and lifecycle socket events
 * @param {import('socket.io').Server} io
 * @param {import('socket.io').Socket} socket
 */
const registerRoomHandlers = (io, socket) => {
  /**
   * Client joins listening party socket room
   * data: { roomId?: string, roomCode?: string }
   */
  socket.on('room:join', async (data, callback) => {
    try {
      const roomIdentifier = data?.roomId || data?.roomCode || data?.code;
      if (!roomIdentifier) {
        if (callback) callback({ success: false, message: 'roomId or roomCode is required' });
        return;
      }

      const identifier = String(roomIdentifier);
      const roomQuery = identifier.includes('JAM-')
        ? { $or: [{ code: identifier.toUpperCase() }, { inviteCode: identifier.toUpperCase() }] }
        : { _id: roomIdentifier };
      const room = await Room.findOne(roomQuery);
      if (!room || !room.isActive) {
        if (callback) callback({ success: false, message: 'Room not found or inactive' });
        return;
      }

      if (socket.activeRoomId && socket.activeRoomId !== room._id.toString()) {
        const previousRoom = await Room.findById(socket.activeRoomId);
        const leaveResult = await syncEngine.handleSocketLeave(socket);
        if (previousRoom && !leaveResult?.userStillPresent) {
          await roomService.leaveRoom(previousRoom._id, socket.user._id);
        }
        socket.leave(`room:${socket.activeRoomId}`);
        if (socket.activeRoomCode) {
          socket.leave(socket.activeRoomCode);
          socket.leave(`room:${socket.activeRoomCode}`);
        }
      }

      const roomDetails = await roomService.joinRoom(
        roomIdentifier,
        data?.passcode,
        socket.user,
        data?.inviteCode
      );
      const roomIdStr = roomDetails._id.toString();
      socket.data.roomId = roomIdStr;

      const roomChannel = `room:${roomIdStr}`;

      // Join Socket.io room channels (both ID and Code for convenience)
      socket.join(roomChannel);
      socket.join(room.code);
      socket.join(`room:${room.code}`);
      socket.activeRoomId = roomIdStr;
      socket.activeRoomCode = room.code;

      const userIdStr = socket.user._id.toString();
      const isHost = room.host.toString() === userIdStr;

      // Persist the current socket while preserving room role assigned by the host.
      const participantDoc = await RoomParticipant.findOneAndUpdate(
        { room: room._id, user: socket.user._id },
        { isActive: true, socketId: socket.id, lastActiveAt: new Date() },
        { new: true }
      );

      const userRole = isHost ? 'host' : participantDoc?.role || 'listener';

      // Register presence in memory syncEngine Map
      await syncEngine.registerSocketPresence(room._id, socket, socket.user, userRole);

      // Get full room details & snapshot
      const roomState = await roomService.getRoomState(room._id, socket.user._id);
      await listenSessionService.heartbeat({ roomId: room._id }, socket.user);

      // Emit room:state snapshot to the joining client
      socket.emit('room:state', {
        ...roomState,
        room: roomDetails,
      });

      socket.on('analytics:heartbeat', async (data, callback) => {
        try {
          const roomId = socket.activeRoomId;
          if (!roomId || (data?.roomId && String(data.roomId) !== roomId)) {
            if (callback)
              callback({ success: false, message: 'Join the room before sending a heartbeat.' });
            return;
          }
          const session = await listenSessionService.heartbeat({ roomId }, socket.user);
          if (callback) callback({ success: true, session });
        } catch (err) {
          logger.error(`Analytics heartbeat failed: ${err.message}`);
          if (callback) callback({ success: false, message: err.message });
        }
      });

      logger.debug(
        `Socket ${socket.id} (${socket.user.name}) joined room [${room.code}] / [${roomIdStr}] as ${userRole}`
      );

      if (callback) {
        callback({
          success: true,
          room: roomDetails,
          state: roomState,
        });
      }
    } catch (err) {
      logger.error(`Error in room:join handler: ${err.message}`);
      if (callback) callback({ success: false, message: err.message });
    }
  });

  /**
   * Client leaves listening party socket room
   * data: { roomId?: string, roomCode?: string }
   */
  socket.on('room:leave', async (data, callback) => {
    try {
      const roomIdentifier =
        data?.roomId || data?.roomCode || socket.activeRoomId || socket.activeRoomCode;
      if (roomIdentifier) {
        const strId = String(roomIdentifier);
        const query = strId.includes('JAM-')
          ? { $or: [{ code: strId.toUpperCase() }, { inviteCode: strId.toUpperCase() }] }
          : { _id: roomIdentifier };

        const room = await Room.findOne(query);
        if (room) {
          const roomIdStr = room._id.toString();
          if (!syncEngine.isSocketPresent(socket, room._id)) {
            if (callback) callback({ success: false, message: 'You have not joined this room.' });
            return;
          }

          socket.leave(`room:${roomIdStr}`);
          socket.leave(room.code);
          socket.leave(`room:${room.code}`);

          const leaveResult = await syncEngine.handleSocketLeave(socket);
          if (!leaveResult?.userStillPresent) {
            await roomService.leaveRoom(room._id, socket.user._id);
          }
        }
        socket.activeRoomId = null;
        socket.activeRoomCode = null;
        socket.data.roomId = null;
      }
      if (callback) callback({ success: true });
    } catch (err) {
      if (callback) callback({ success: false, message: err.message });
    }
  });

  /**
   * Disconnect cleanup with presence tracking & host grace period
   */
  socket.on('disconnect', () => {
    syncEngine.handleSocketDisconnect(socket, io);
    if (socket.activeRoomCode) {
      logger.debug(`User ${socket.user?.name} disconnected from room ${socket.activeRoomCode}`);
    }
  });
};

module.exports = registerRoomHandlers;
