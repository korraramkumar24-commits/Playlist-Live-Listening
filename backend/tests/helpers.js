const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const User = require('../src/models/User');

let mongoServer;

const setupTestDB = () => {
  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    const uri = mongoServer.getUri();
    await mongoose.connect(uri);
  });

  afterEach(async () => {
    // Clear all collections between tests to keep tests isolated
    const collections = mongoose.connection.collections;
    for (const key in collections) {
      await collections[key].deleteMany();
    }
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongoServer) {
      await mongoServer.stop();
    }
  });
};

/**
 * Helper to create an active test user
 * @param {object} overrides
 */
const createTestUser = async (overrides = {}) => {
  const defaultUser = {
    name: 'Alex Rivera',
    username: `alex_${Date.now()}_${Math.random().toString(36).substring(7)}`.toLowerCase(),
    email: `alex_${Date.now()}_${Math.random().toString(36).substring(7)}@example.com`,
    password: 'password123',
    role: 'user',
    status: 'active',
    ...overrides,
  };

  const crypto = require('crypto');
  const bcrypt = require('bcryptjs');
  const user = new User(defaultUser);
  const accessToken = user.generateAccessToken();
  const refreshToken = user.generateRefreshToken();
  const tokenSha = crypto.createHash('sha256').update(refreshToken).digest('hex');
  const salt = await bcrypt.genSalt(10);
  user.refreshToken = await bcrypt.hash(tokenSha, salt);
  await user.save();

  return { user, accessToken, refreshToken, rawPassword: defaultUser.password };
};

module.exports = {
  setupTestDB,
  createTestUser,
};
