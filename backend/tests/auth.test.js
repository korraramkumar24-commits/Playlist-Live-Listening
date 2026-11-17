const request = require('supertest');
const app = require('../src/app');
const User = require('../src/models/User');
const RefreshToken = require('../src/models/RefreshToken');
const { setupTestDB, createTestUser } = require('./helpers');

setupTestDB();

describe('Phase 1 - Auth & Authorization (JWT) Endpoints', () => {
  describe('POST /api/v1/auth/register', () => {
    it('should register a new user successfully with name, email, password, and username', async () => {
      const res = await request(app).post('/api/v1/auth/register').send({
        name: 'Sarah Connor',
        username: 'sarah_c',
        email: 'sarah@example.com',
        password: 'securePassword123',
      });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty('accessToken');
      expect(res.body.data).toHaveProperty('refreshToken');
      expect(res.body.data.user.email).toBe('sarah@example.com');
      expect(res.body.data.user.username).toBe('sarah_c');
      expect(res.body.data.user.status).toBe('active');
      expect(res.body.data.user).not.toHaveProperty('password');
    });

    it('should reject attempts to assign a global role during public registration', async () => {
      const res = await request(app).post('/api/v1/auth/register').send({
        name: 'Privilege Escalation',
        username: 'role_override',
        email: 'role-override@example.com',
        password: 'securePassword123',
        role: 'admin',
      });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(await User.countDocuments({ email: 'role-override@example.com' })).toBe(0);
    });

    it('should reject registration if email is already registered', async () => {
      await createTestUser({ email: 'duplicate@example.com', username: 'user_orig' });

      const res = await request(app).post('/api/v1/auth/register').send({
        name: 'Another User',
        username: 'user_new',
        email: 'duplicate@example.com',
        password: 'password123',
      });

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/already exists/i);
    });

    it('should reject registration if username is already taken', async () => {
      await createTestUser({ email: 'first@example.com', username: 'cool_dj' });

      const res = await request(app).post('/api/v1/auth/register').send({
        name: 'Second User',
        username: 'cool_dj',
        email: 'second@example.com',
        password: 'password123',
      });

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/username is already taken/i);
    });
  });

  describe('POST /api/v1/auth/login', () => {
    it('should login an existing user with valid email and password', async () => {
      const { user, rawPassword } = await createTestUser({
        email: 'login_test@example.com',
        username: 'logintest',
        password: 'mySecretPassword!',
      });

      const res = await request(app).post('/api/v1/auth/login').send({
        email: 'login_test@example.com',
        password: rawPassword,
      });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user._id).toBe(user._id.toString());
      expect(res.body.data).toHaveProperty('accessToken');
      expect(res.body.data).toHaveProperty('refreshToken');
    });

    it('should allow login with username instead of email', async () => {
      const { user, rawPassword } = await createTestUser({
        email: 'userlogin@example.com',
        username: 'dj_master',
        password: 'password123',
      });

      const res = await request(app).post('/api/v1/auth/login').send({
        email: 'dj_master',
        password: rawPassword,
      });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user._id).toBe(user._id.toString());
    });

    it('should forbid banned users from logging in', async () => {
      const { rawPassword } = await createTestUser({
        email: 'banned@example.com',
        status: 'banned',
        isActive: false,
      });

      const res = await request(app).post('/api/v1/auth/login').send({
        email: 'banned@example.com',
        password: rawPassword,
      });

      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/banned/i);
    });

    it('should forbid suspended users from logging in', async () => {
      const { rawPassword } = await createTestUser({
        email: 'suspended@example.com',
        status: 'suspended',
        isActive: false,
      });

      const res = await request(app).post('/api/v1/auth/login').send({
        email: 'suspended@example.com',
        password: rawPassword,
      });

      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/suspended/i);
    });
  });

  describe('POST /api/v1/auth/refresh (Token Rotation & Reuse Detection)', () => {
    it('should rotate tokens via /api/v1/auth/refresh', async () => {
      const { user, refreshToken } = await createTestUser();
      const previousHash = user.refreshToken;
      await RefreshToken.create({
        user: user._id,
        token: previousHash,
        expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
      });

      const res = await request(app).post('/api/v1/auth/refresh').send({ refreshToken });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty('accessToken');
      expect(res.body.data).toHaveProperty('refreshToken');
      expect(res.body.data.refreshToken).not.toBe(refreshToken);
      const consumed = await RefreshToken.findOne({ user: user._id, token: previousHash });
      expect(consumed.revokedAt).toBeInstanceOf(Date);
      expect(await RefreshToken.countDocuments({ user: user._id, revokedAt: null })).toBe(1);
    });

    it('should detect compromised/reused tokens and revoke all user sessions', async () => {
      const { refreshToken } = await createTestUser();

      // First refresh succeeds and rotates
      const firstRefresh = await request(app).post('/api/v1/auth/refresh').send({ refreshToken });
      expect(firstRefresh.status).toBe(200);

      // Attempting to reuse old rotated token triggers reuse detection
      const reuseAttempt = await request(app).post('/api/v1/auth/refresh').send({ refreshToken });

      expect(reuseAttempt.status).toBe(401);
      expect(reuseAttempt.body.message).toMatch(/Compromised or reused/i);
    });
  });

  describe('GET /api/v1/auth/me & POST /api/v1/auth/logout', () => {
    it('should retrieve current user details on GET /api/v1/auth/me', async () => {
      const { user, accessToken } = await createTestUser();

      const res = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${accessToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user._id).toBe(user._id.toString());
    });

    it('should revoke refresh token on POST /api/v1/auth/logout', async () => {
      const { user, accessToken } = await createTestUser();
      await RefreshToken.create({
        user: user._id,
        token: 'stored-refresh-token-hash',
        expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
      });

      const res = await request(app)
        .post('/api/v1/auth/logout')
        .set('Authorization', `Bearer ${accessToken}`);

      expect(res.status).toBe(200);
      expect(res.body.message).toMatch(/logged out/i);
      expect(await RefreshToken.countDocuments({ user: user._id, revokedAt: null })).toBe(0);
    });
  });

  describe('User Profile & Password Management (PUT /users/me & PUT /users/me/password)', () => {
    it('should update name, avatar, bio, and preferences via PUT /api/v1/users/me', async () => {
      const { accessToken } = await createTestUser();

      const res = await request(app)
        .put('/api/v1/users/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          name: 'Alex Producer',
          bio: 'Synthesizer enthusiast and French House DJ',
          preferences: {
            favoriteGenres: ['Synthwave', 'French House'],
            theme: 'dark',
          },
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user.name).toBe('Alex Producer');
      expect(res.body.data.user.bio).toBe('Synthesizer enthusiast and French House DJ');
      expect(res.body.data.user.preferences.favoriteGenres).toContain('Synthwave');
    });

    it('should update password via PUT /api/v1/users/me/password', async () => {
      const { user, accessToken, rawPassword } = await createTestUser();
      await RefreshToken.create({
        user: user._id,
        token: 'stored-refresh-token-hash',
        expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
      });

      const res = await request(app)
        .put('/api/v1/users/me/password')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          currentPassword: rawPassword,
          newPassword: 'BrandNewPassword2026!',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(await RefreshToken.countDocuments({ user: user._id, revokedAt: null })).toBe(0);

      // Verify new password can be used to login
      const loginRes = await request(app).post('/api/v1/auth/login').send({
        email: user.email,
        password: 'BrandNewPassword2026!',
      });

      expect(loginRes.status).toBe(200);
    });
  });

  describe('Password Reset Flow (POST /auth/forgot-password & POST /auth/reset-password/:token)', () => {
    it('should request forgot-password email and reset password using token', async () => {
      const { user } = await createTestUser({ email: 'forgot@example.com' });
      await RefreshToken.create({
        user: user._id,
        token: 'stored-refresh-token-hash',
        expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
      });

      // 1. Request reset link
      const forgotRes = await request(app)
        .post('/api/v1/auth/forgot-password')
        .send({ email: 'forgot@example.com' });

      expect(forgotRes.status).toBe(200);
      expect(forgotRes.body.success).toBe(true);

      // Extract user to retrieve plain generated token for test
      const updatedUser = await User.findById(user._id).select(
        '+resetPasswordToken +resetPasswordExpires'
      );
      expect(updatedUser.resetPasswordToken).toBeDefined();

      // We can generate a token using user model method to test verification
      const rawToken = updatedUser.generatePasswordResetToken();
      await updatedUser.save();

      // 2. Reset password using valid token
      const resetRes = await request(app)
        .post(`/api/v1/auth/reset-password/${rawToken}`)
        .send({ password: 'ResetSuccessfully2026!' });

      expect(resetRes.status).toBe(200);
      expect(resetRes.body.message).toMatch(/reset successfully/i);
      expect(await RefreshToken.countDocuments({ user: user._id, revokedAt: null })).toBe(0);

      // 3. Login with newly reset password
      const loginRes = await request(app).post('/api/v1/auth/login').send({
        email: 'forgot@example.com',
        password: 'ResetSuccessfully2026!',
      });

      expect(loginRes.status).toBe(200);
      expect(loginRes.body.data).toHaveProperty('accessToken');
    });
  });

  describe('Public Profile (GET /api/v1/users/:id/public)', () => {
    it('should return safe public profile fields without exposing email, status, or tokens', async () => {
      const { user } = await createTestUser({
        name: 'Public DJ',
        username: 'publicdj',
        bio: 'Just here for the vibes',
      });

      const res = await request(app).get(`/api/v1/users/${user._id}/public`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.profile.name).toBe('Public DJ');
      expect(res.body.data.profile.username).toBe('publicdj');
      expect(res.body.data.profile.bio).toBe('Just here for the vibes');
      expect(res.body.data.profile).not.toHaveProperty('email');
      expect(res.body.data.profile).not.toHaveProperty('password');
      expect(res.body.data.profile.stats).toHaveProperty('publicPlaylistsCount');
      expect(res.body.data.profile.stats).toHaveProperty('hostedRoomsCount');
    });

    it('should allow fetching public profile by username', async () => {
      await createTestUser({
        username: 'groove_master',
      });

      const res = await request(app).get('/api/v1/users/groove_master/public');

      expect(res.status).toBe(200);
      expect(res.body.data.profile.username).toBe('groove_master');
    });
  });
});
