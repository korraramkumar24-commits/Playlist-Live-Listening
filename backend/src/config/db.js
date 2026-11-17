const mongoose = require('mongoose');
const env = require('./env');
const logger = require('../utils/logger');

const MAX_RETRIES = 5;
const RETRY_INTERVAL_MS = 3000;

/**
 * Connect to MongoDB instance with automatic retry and event monitoring
 * @param {number} retryCount
 */
const connectDB = async (retryCount = 0) => {
  try {
    const conn = await mongoose.connect(env.MONGO_URI, {
      serverSelectionTimeoutMS: 5000,
      autoIndex: env.NODE_ENV !== 'production',
    });

    logger.info(`MongoDB Connected successfully: ${conn.connection.host}/${conn.connection.name}`);
    return conn;
  } catch (error) {
    logger.error(
      `MongoDB Connection Attempt ${retryCount + 1}/${MAX_RETRIES} Failed: ${error.message}`
    );

    if (env.NODE_ENV === 'test') {
      throw error;
    }

    if (retryCount < MAX_RETRIES - 1) {
      logger.info(`Retrying MongoDB connection in ${RETRY_INTERVAL_MS / 1000} seconds...`);
      await new Promise((resolve) => setTimeout(resolve, RETRY_INTERVAL_MS));
      return connectDB(retryCount + 1);
    }

    logger.error('Exhausted all MongoDB connection retries.');
    throw error;
  }
};

mongoose.connection.on('disconnected', () => {
  logger.warn('MongoDB disconnected. Attempting automatic reconnection...');
});

mongoose.connection.on('reconnected', () => {
  logger.info('MongoDB reconnected successfully.');
});

mongoose.connection.on('error', (err) => {
  logger.error(`MongoDB runtime error: ${err.message}`);
});

/**
 * Gracefully close MongoDB connection during server shutdown
 */
const disconnectDB = async () => {
  try {
    await mongoose.connection.close();
    logger.info('MongoDB connection closed cleanly.');
  } catch (err) {
    logger.error(`Error closing MongoDB connection: ${err.message}`);
  }
};

module.exports = { connectDB, disconnectDB };
