const request = require('supertest');
const app = require('../src/app');
const User = require('../src/models/User');
const RefreshToken = require('../src/models/RefreshToken');
const Room = require('../src/models/Room');
const RoomParticipant = require('../src/models/RoomParticipant');
const Report = require('../src/models/Report');
const Tip = require('../src/models/Tip');
const Payout = require('../src/models/Payout');
const AuditLog = require('../src/models/AuditLog');
const { setupTestDB, createTestUser } = require('./helpers');

setupTestDB();

describe('Phase 11 - Admin', () => {
  let admin;
  let adminToken;
  let user;
  let userToken;
  let room;
  let report;

  beforeEach(async () => {
    const adminAuth = await createTestUser({
      name: 'Admin Operator',
      username: 'admin_operator',
      role: 'admin',
    });
    admin = adminAuth.user;
    adminToken = adminAuth.accessToken;
    const userAuth = await createTestUser({
      name: 'Regular Member',
      username: 'regular_member',
    });
    user = userAuth.user;
    userToken = userAuth.accessToken;

    room = await Room.create({
      title: 'Admin Review Room',
      code: `JAM-${Math.random().toString(16).slice(2, 8).toUpperCase()}`,
      host: user._id,
      participants: [
        { user: user._id, role: 'host' },
        { user: admin._id, role: 'listener' },
      ],
    });
    await RoomParticipant.create([
      { room: room._id, user: user._id, role: 'host', isActive: true },
      { room: room._id, user: admin._id, role: 'listener', isActive: true },
    ]);
    report = await Report.create({
      reporter: user._id,
      room: room._id,
      targetType: 'room',
      targetId: room._id,
      reason: 'Inappropriate room title',
    });
  });

  it('protects every endpoint and supports filtered, paginated user and room lists', async () => {
    const unauthenticated = await request(app).get('/api/v1/admin/users');
    expect(unauthenticated.status).toBe(401);
    const forbidden = await request(app)
      .get('/api/v1/admin/users')
      .set('Authorization', `Bearer ${userToken}`);
    expect(forbidden.status).toBe(403);

    const users = await request(app)
      .get('/api/v1/admin/users?q=regular&status=active&page=1&limit=1')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(users.status).toBe(200);
    expect(users.body.data.users).toHaveLength(1);
    expect(users.body.data.users[0].username).toBe(user.username);
    expect(users.body.meta.totalCount).toBe(1);

    const rooms = await request(app)
      .get('/api/v1/admin/rooms?active=true')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(rooms.status).toBe(200);
    expect(rooms.body.data.rooms[0]._id).toBe(room._id.toString());
  });

  it('updates user account status, revokes refresh tokens, and writes an audit entry', async () => {
    await RefreshToken.create({
      user: user._id,
      token: 'hashed-refresh-token',
      expiresAt: new Date(Date.now() + 60_000),
    });

    const response = await request(app)
      .patch(`/api/v1/admin/users/${user._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'suspended', reason: 'Repeated policy violations' });
    expect(response.status).toBe(200);
    expect(response.body.data.user.status).toBe('suspended');
    expect(response.body.data.tokensRevoked).toBe(true);
    expect(await RefreshToken.countDocuments({ user: user._id, revokedAt: null })).toBe(0);
    expect((await User.findById(user._id)).isActive).toBe(false);
    expect((await AuditLog.findOne({ action: 'admin.user.updated' })).details).toMatchObject({
      reason: 'Repeated policy violations',
      before: { status: 'active' },
      after: { status: 'suspended' },
    });
    const blocked = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${userToken}`);
    expect(blocked.status).toBe(403);
  });

  it('resolves reports and force-closes rooms with audit entries', async () => {
    const resolved = await request(app)
      .patch(`/api/v1/admin/reports/${report._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        status: 'resolved',
        reason: 'Reviewed and addressed',
        actionTaken: 'Room title updated',
      });
    expect(resolved.status).toBe(200);
    expect(resolved.body.data.report.status).toBe('resolved');

    const closed = await request(app)
      .delete(`/api/v1/admin/rooms/${room._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Repeated policy violations' });
    expect(closed.status).toBe(200);
    expect((await Room.findById(room._id)).isActive).toBe(false);
    expect(await RoomParticipant.countDocuments({ room: room._id, isActive: true })).toBe(0);
    expect(await AuditLog.countDocuments({ actor: admin._id })).toBe(2);
  });

  it('shows platform stats, moderates payouts safely, and exposes audit logs', async () => {
    await Tip.create({
      sender: admin._id,
      recipient: user._id,
      room: room._id,
      amount: 1250,
      provider: 'razorpay',
      status: 'succeeded',
    });
    const stats = await request(app)
      .get('/api/v1/admin/stats')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(stats.status).toBe(200);
    expect(stats.body.data.users.total).toBe(2);
    expect(stats.body.data.liveRooms).toBe(1);
    expect(stats.body.data.listenersNow).toBe(2);
    expect(stats.body.data.tips.volumePaise).toBe(1250);
    expect(stats.body.data.reportsOpen).toBe(1);

    const payout = await Payout.create({
      user: user._id,
      amount: 5000,
      currency: 'INR',
      provider: 'razorpay',
      status: 'pending',
    });
    const account = await User.findById(user._id).select('+availableEarningsPaise');
    account.availableEarningsPaise = 0;
    await account.save();

    const rejected = await request(app)
      .patch(`/api/v1/admin/payouts/${payout._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'rejected', reason: 'Bank details could not be verified' });
    expect(rejected.status).toBe(200);
    expect(rejected.body.data.payout.status).toBe('rejected');
    expect(
      (await User.findById(user._id).select('+availableEarningsPaise')).availableEarningsPaise
    ).toBe(5000);

    const approvedPayout = await Payout.create({
      user: user._id,
      amount: 2000,
      currency: 'INR',
      provider: 'razorpay',
      status: 'pending',
    });
    const approved = await request(app)
      .patch(`/api/v1/admin/payouts/${approvedPayout._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'approved', reason: 'Verified payout details' });
    expect(approved.status).toBe(200);
    expect(approved.body.data.payout.status).toBe('approved');
    expect(
      (await User.findById(user._id).select('+availableEarningsPaise')).availableEarningsPaise
    ).toBe(5000);

    const payoutList = await request(app)
      .get('/api/v1/admin/payouts?status=rejected')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(payoutList.body.data.payouts).toHaveLength(1);

    const duplicateDecision = await request(app)
      .patch(`/api/v1/admin/payouts/${payout._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'rejected', reason: 'Repeat action' });
    expect(duplicateDecision.status).toBe(400);
    expect(
      (await User.findById(user._id).select('+availableEarningsPaise')).availableEarningsPaise
    ).toBe(5000);

    const logs = await request(app)
      .get('/api/v1/admin/audit-logs?page=1&limit=10')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(logs.status).toBe(200);
    expect(logs.body.data.logs.some((log) => log.action === 'admin.payout.rejected')).toBe(true);
  });
});
