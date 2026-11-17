const jwt = require('jsonwebtoken');
const env = require('../config/env');
const User = require('../models/User');
const Ban = require('../models/Ban');
const Room = require('../models/Room');
const logger = require('../utils/logger');

/**
 * Socket.io Authentication Middleware
 * Authenticates socket connections via JWT token in handshake auth or headers
 */
const socketAuth = async (socket, next) => {
  try {
    let token = socket.handshake.auth?.token;

    if (!token && socket.handshake.headers?.authorization) {
      const parts = socket.handshake.headers.authorization.split(' ');
      if (parts[0] === 'Bearer' && parts[1]) {
        token = parts[1];
      }
    }

    if (!token) {
      return next(new Error('Authentication error: Token required.'));
    }

    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET);
    const user = await User.findById(decoded.id).lean();

    if (!user) {
      return next(new Error('Authentication error: User not found.'));
    }

    if (!user.isActive || user.status !== 'active') {
      return next(new Error('Authentication error: Account is not active.'));
    }

    // Attach authenticated user to socket
    socket.user = user;
    socket.data.userId = user._id.toString();

    const roomIdentifier = socket.handshake.auth?.roomId || socket.handshake.auth?.roomCode;
    if (roomIdentifier) {
      const roomQuery = String(roomIdentifier).startsWith('JAM-')
        ? {
            $or: [
              { code: String(roomIdentifier).toUpperCase() },
              { inviteCode: String(roomIdentifier).toUpperCase() },
            ],
          }
        : { _id: roomIdentifier };
      const room = await Room.findOne(roomQuery).select('_id');
      if (room) {
        const activeBan = await Ban.exists({
          user: user._id,
          isActive: true,
          $and: [
            { $or: [{ scope: 'global' }, { scope: 'room', room: room._id }] },
            { $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }] },
          ],
        });
        if (activeBan) return next(new Error('You are banned from joining this room.'));
      }
    }
    next();
  } catch (err) {
    logger.warn(`Socket authentication failed for id ${socket.id}: ${err.message}`);
    return next(new Error(`Authentication error: ${err.message}`));
  }
};

module.exports = socketAuth;
