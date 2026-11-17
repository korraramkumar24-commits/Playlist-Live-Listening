const socketAuth = require('./socketAuth');
const registerRoomHandlers = require('./roomSocketHandler');
const registerPlaybackHandlers = require('./playbackSocketHandler');
const registerQueueHandlers = require('./queueSocketHandler');
const registerChatHandlers = require('./chatSocketHandler');
const logger = require('../utils/logger');
const env = require('../config/env');
const { consumeEventBudget } = require('../config/redis');

const localEventBuckets = new Map();
let localCleanupCounter = 0;

const localCleanupTimer = setInterval(() => {
  const cutoff = Date.now() - env.SOCKET_EVENT_WINDOW_MS;
  for (const [key, value] of localEventBuckets) {
    if (value.startedAt <= cutoff) localEventBuckets.delete(key);
  }
}, env.SOCKET_EVENT_WINDOW_MS);
localCleanupTimer.unref();

const consumeLocalEventBudget = (userId, now) => {
  const previous = localEventBuckets.get(userId) || { startedAt: now, count: 0 };
  const bucket =
    now - previous.startedAt >= env.SOCKET_EVENT_WINDOW_MS
      ? { startedAt: now, count: 0 }
      : previous;
  bucket.count += 1;
  localEventBuckets.set(userId, bucket);
  localCleanupCounter += 1;
  if (localCleanupCounter >= 128) {
    for (const [key, value] of localEventBuckets) {
      if (now - value.startedAt >= env.SOCKET_EVENT_WINDOW_MS) localEventBuckets.delete(key);
    }
    localCleanupCounter = 0;
  }
  return bucket.count;
};

/**
 * Socket.io Central Registration
 * Wires authentication middleware and module handlers
 * @param {import('socket.io').Server} io
 */
const registerSockets = (io) => {
  // Apply JWT authentication middleware to all socket handshakes
  io.use(socketAuth);

  io.on('connection', (socket) => {
    logger.info(
      `Socket client authenticated & connected: [ID: ${socket.id}] [User: ${socket.user?.name} (${socket.user?.email})]`
    );

    socket.use((packet, next) => {
      const userId = socket.user._id.toString();
      const redisKey = `socket-events:${userId}:${Math.floor(Date.now() / env.SOCKET_EVENT_WINDOW_MS)}`;
      const consume = env.REDIS_URL
        ? consumeEventBudget(redisKey, env.SOCKET_EVENT_WINDOW_MS)
        : Promise.resolve(consumeLocalEventBudget(userId, Date.now()));

      consume
        .then((count) => {
          if (count <= env.SOCKET_EVENT_MAX) return next();
          socket.emit('socket:rate_limited', { message: 'Socket event rate limit exceeded.' });
          socket.disconnect(true);
          return next(new Error('Socket event rate limit exceeded.'));
        })
        .catch((error) => {
          logger.error(`Socket event rate limiter failed: ${error.message}`);
          return next(error);
        });
    });

    // Register modular event handlers
    registerRoomHandlers(io, socket);
    registerPlaybackHandlers(io, socket);
    registerQueueHandlers(io, socket);
    registerChatHandlers(io, socket);

    socket.on('error', (err) => {
      logger.error(`Socket runtime error on ID ${socket.id}: ${err.message}`);
    });

    socket.on('disconnect', (reason) => {
      logger.info(`Socket client disconnected: [ID: ${socket.id}] [Reason: ${reason}]`);
    });
  });

  // Start periodic drift-correction and auto-advance background engine
  const syncEngine = require('../services/syncEngine');
  if (process.env.NODE_ENV !== 'test') {
    syncEngine.startSyncEngine(io);
  }

  logger.info(
    'All real-time Socket.io modules (Room, Authoritative Playback, Queue, Chat, AI DJ) registered successfully.'
  );
};

module.exports = registerSockets;
