const http = require('http');
const app = require('./app');
const env = require('./config/env');
const { connectDB, disconnectDB } = require('./config/db');
const { initSocket } = require('./config/socket');
const { connectRedis, disconnectRedis } = require('./config/redis');
const registerSockets = require('./sockets');
const logger = require('./utils/logger');
const { startDailyRollups, stopDailyRollups } = require('./services/dailyStatsService');

const startServer = async () => {
  try {
    // 1. Connect to MongoDB
    await connectDB();
    startDailyRollups();

    // 2. Create HTTP Server
    const httpServer = http.createServer(app);

    // 3. Initialize Socket.io and register modules
    const io = initSocket(httpServer);
    await connectRedis(io);
    registerSockets(io);

    // 4. Start Listening
    const server = httpServer.listen(env.PORT, () => {
      logger.info(`=======================================================`);
      logger.info(` Spotify Jam-Style Live Listening Platform Backend`);
      logger.info(` Environment: [${env.NODE_ENV}]`);
      logger.info(` Server running at: http://localhost:${env.PORT}`);
      logger.info(` API v1 Base URL: http://localhost:${env.PORT}/api/v1`);
      logger.info(` Health Check:    http://localhost:${env.PORT}/api/v1/health`);
      logger.info(`=======================================================`);
    });

    // Graceful Shutdown Handler
    let shuttingDown = false;
    const handleShutdown = async (signal) => {
      if (shuttingDown) return;
      shuttingDown = true;
      logger.info(`Received ${signal}. Starting graceful shutdown...`);
      const forceExitTimer = setTimeout(() => {
        logger.error('Graceful shutdown timed out. Forcing process termination.');
        process.exit(1);
      }, 10000);

      try {
        stopDailyRollups();
        await new Promise((resolve) => io.close(resolve));
        await disconnectRedis();
        await disconnectDB();
        logger.info('Exiting process cleanly.');
        clearTimeout(forceExitTimer);
        process.exit(0);
      } catch (error) {
        logger.error(`Graceful shutdown failed: ${error.message}`);
        clearTimeout(forceExitTimer);
        process.exit(1);
      }
    };

    process.on('SIGTERM', () => void handleShutdown('SIGTERM'));
    process.on('SIGINT', () => void handleShutdown('SIGINT'));

    process.on('unhandledRejection', (reason, promise) => {
      logger.error('Unhandled Promise Rejection at:', promise, 'reason:', reason);
    });

    process.on('uncaughtException', (error) => {
      logger.error(`Uncaught Exception: ${error.message}`, { stack: error.stack });
      process.exit(1);
    });

    return { server, io };
  } catch (error) {
    logger.error(`Critical server initialization error: ${error.message}`);
    process.exit(1);
  }
};

if (process.env.NODE_ENV !== 'test') {
  startServer();
}

module.exports = { startServer };
