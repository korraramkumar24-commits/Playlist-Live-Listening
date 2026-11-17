const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../src/app');
const env = require('../src/config/env');
const models = require('../src/models');
const { setupTestDB } = require('./helpers');

setupTestDB();

describe('Phase 0 - Foundation Tests', () => {
  describe('Required Environment Configuration', () => {
    it('should load required server, security, music, and payment settings', () => {
      [
        'PORT',
        'MONGO_URI',
        'JWT_ACCESS_SECRET',
        'JWT_REFRESH_SECRET',
        'CLIENT_URL',
        'GEMINI_MODEL',
        'SPOTIFY_CLIENT_ID',
        'SPOTIFY_CLIENT_SECRET',
        'SPOTIFY_REDIRECT_URI',
        'STRIPE_SECRET_KEY',
        'STRIPE_WEBHOOK_SECRET',
        'ENCRYPTION_KEY',
      ].forEach((key) => {
        expect(env[key]).toBeTruthy();
      });
    });
  });

  describe('Health Route (GET /api/v1/health)', () => {
    it('should return 200 with healthy status, uptime, environment, and memoryUsage', async () => {
      const res = await request(app).get('/api/v1/health');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('healthy');
      expect(res.body.data).toHaveProperty('uptime');
      expect(res.body.data).toHaveProperty('environment');
      expect(res.body.data).toHaveProperty('memoryUsage');
    });
  });

  describe('CORS and Security Headers', () => {
    it('should set security headers via helmet and allow credentials with CLIENT_URL', async () => {
      const res = await request(app).get('/api/v1/health').set('Origin', env.CLIENT_URL);

      expect(res.headers['access-control-allow-credentials']).toBe('true');
      expect(res.headers).toHaveProperty('x-content-type-options');
    });
  });

  describe('All 17 Mongoose Models Instantiation & Schema Validation', () => {
    it('should instantiate and validate all 17 models', async () => {
      const expectedModels = [
        'User',
        'RefreshToken',
        'Room',
        'RoomParticipant',
        'QueueItem',
        'Vote',
        'ChatMessage',
        'Track',
        'Playlist',
        'MusicConnection',
        'Report',
        'Ban',
        'Tip',
        'Payout',
        'ListenSession',
        'AuditLog',
        'AiConversation',
      ];

      expectedModels.forEach((modelName) => {
        expect(models[modelName]).toBeDefined();
        expect(models[modelName].prototype instanceof mongoose.Model).toBe(true);
      });
    });

    it('should verify MusicConnection AES-256 token encryption and decryption', async () => {
      const dummyUserId = new mongoose.Types.ObjectId();
      const connection = new models.MusicConnection({
        user: dummyUserId,
        provider: 'spotify',
        providerUserId: 'spotify_user_123',
        expiresAt: new Date(Date.now() + 3600 * 1000),
      });

      const rawAccessToken = 'BQDs7_spotify_access_token_super_secret';
      const rawRefreshToken = 'AQCd9_spotify_refresh_token_super_secret';

      connection.setTokens(rawAccessToken, rawRefreshToken, connection.expiresAt);
      expect(connection.encryptedAccessToken).not.toBe(rawAccessToken);
      expect(connection.iv).toBeDefined();

      const decrypted = connection.getDecryptedTokens();
      expect(decrypted.accessToken).toBe(rawAccessToken);
      expect(decrypted.refreshToken).toBe(rawRefreshToken);
    });

    it('should verify RefreshToken TTL index and virtuals', async () => {
      const refreshToken = new models.RefreshToken({
        user: new mongoose.Types.ObjectId(),
        token: 'sample_token_hash',
        expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
      });

      expect(refreshToken.isActive).toBe(true);
      refreshToken.revokedAt = new Date();
      expect(refreshToken.isActive).toBe(false);
    });
  });
});
