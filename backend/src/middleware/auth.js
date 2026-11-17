const jwt = require('jsonwebtoken');
const env = require('../config/env');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const User = require('../models/User');

/**
 * Protect routes: Authenticates incoming request via JWT Bearer Token
 * Enforces account status check (active / suspended / banned)
 */
const protect = asyncHandler(async (req, res, next) => {
  let token;

  const authorization = req.headers.authorization;
  const match = typeof authorization === 'string' && authorization.match(/^Bearer\s+(\S+)$/i);
  token = match ? match[1] : null;

  if (!token) {
    return next(
      new ApiError(401, 'Authentication required. No Bearer token provided in Authorization header.')
    );
  }

  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET);

    // Verify user exists and verify account status
    const user = await User.findById(decoded.id).select('+role +status +isActive');
    if (!user) {
      return next(new ApiError(401, 'User associated with this token no longer exists.'));
    }

    if (user.status === 'banned') {
      return next(new ApiError(403, 'Your account has been permanently banned from the platform.'));
    }

    if (user.status === 'suspended' || !user.isActive) {
      return next(new ApiError(403, 'Your account has been suspended. Please contact support.'));
    }

    req.user = user;
    next();
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      return next(new ApiError(401, 'Access token has expired. Please refresh your session.'));
    }
    if (error.name === 'JsonWebTokenError' || error.name === 'NotBeforeError') {
      return next(new ApiError(401, 'Invalid or malformed access token.'));
    }
    return next(error);
  }
});

/**
 * Authorize Global Roles (e.g. 'admin', 'user')
 * @param  {...string} roles - Allowed roles
 */
const authorizeGlobal = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return next(new ApiError(401, 'Authentication required.'));
    }

    if (!roles.includes(req.user.role)) {
      return next(
        new ApiError(
          403,
          `Forbidden: Role '${req.user.role}' is not authorized to access this resource. Required: [${roles.join(', ')}]`
        )
      );
    }

    next();
  };
};

/**
 * Require Room Role Middleware
 * Validates participant room role by inspecting the Room and RoomParticipant model
 * @param  {...string} allowedRoles - e.g. 'host', 'co-host', 'listener'
 */
const requireRoomRole = (...allowedRoles) => {
  return asyncHandler(async (req, res, next) => {
    if (!req.user) {
      return next(new ApiError(401, 'Authentication required.'));
    }

    const Room = require('../models/Room');
    const RoomParticipant = require('../models/RoomParticipant');

    const roomId = req.params.roomId || req.params.id || req.body.roomId;
    if (!roomId) {
      return next(new ApiError(400, 'Room identifier parameter (roomId or id) is required.'));
    }

    const strId = String(roomId);
    const roomQuery = strId.includes('JAM-') ? { code: strId.toUpperCase() } : { _id: roomId };
    const room = await Room.findOne(roomQuery);
    if (!room) {
      return next(new ApiError(404, 'Listening room not found.'));
    }

    const userIdStr = req.user._id.toString();
    const isPrimaryHost = room.host.toString() === userIdStr;

    let role = null;
    let participantDoc = null;

    if (isPrimaryHost) {
      role = 'host';
    } else {
      // Query RoomParticipant model
      participantDoc = await RoomParticipant.findOne({
        room: room._id,
        user: req.user._id,
        isActive: true,
      });

      if (participantDoc) {
        role = participantDoc.role;
      } else {
        // Fallback to embedded participants list in room document
        const embedded = room.participants?.find((p) => p.user.toString() === userIdStr);
        if (embedded) {
          role = embedded.role;
        }
      }
    }

    if (!role) {
      return next(
        new ApiError(
          403,
          'Forbidden: You are not an active participant in this room. Please join the room first.'
        )
      );
    }

    if (!allowedRoles.includes(role)) {
      return next(
        new ApiError(
          403,
          `Forbidden: Room role '${role}' cannot perform this action. Required role: [${allowedRoles.join(', ')}]`
        )
      );
    }

    req.room = room;
    req.participantRole = role;
    req.roomParticipant = participantDoc;
    next();
  });
};

module.exports = {
  protect,
  authorizeGlobal,
  requireRoomRole,
};
