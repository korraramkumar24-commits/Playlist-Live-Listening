const { Server } = require('socket.io');
const env = require('./env');
const { rejectDisallowedOrigin } = require('./corsPolicy');
const logger = require('../utils/logger');

let io = null;

/**
 * Initialize Socket.io instance with HTTP server and CORS settings
 * @param {import('http').Server} httpServer
 * @returns {Server}
 */
const initSocket = (httpServer) => {
  io = new Server(httpServer, {
    cors: {
      origin: (origin, callback) =>
        rejectDisallowedOrigin(origin, callback, 'Blocked by Socket.IO CORS policy'),
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      credentials: true,
    },
    pingTimeout: env.SOCKET_PING_TIMEOUT,
    pingInterval: env.SOCKET_PING_INTERVAL,
    transports: ['websocket', 'polling'],
  });

  logger.info(`Socket.io server initialized with CLIENT_URL [${env.CLIENT_URL}] and CORS.`);
  return io;
};

/**
 * Get the initialized Socket.io instance
 * @returns {Server}
 */
const getIO = () => {
  if (!io) {
    throw new Error('Socket.io has not been initialized. Call initSocket first.');
  }
  return io;
};

module.exports = { initSocket, getIO };
