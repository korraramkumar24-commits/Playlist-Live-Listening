const request = require('supertest');
const http = require('http');
const ioClient = require('socket.io-client');
const app = require('../src/app');
const { initSocket } = require('../src/config/socket');
const registerSockets = require('../src/sockets');
const Room = require('../src/models/Room');
const RoomParticipant = require('../src/models/RoomParticipant');
const AuditLog = require('../src/models/AuditLog');
const Report = require('../src/models/Report');
const socketAuth = require('../src/sockets/socketAuth');
const syncEngine = require('../src/services/syncEngine');
const { setupTestDB, createTestUser } = require('./helpers');

setupTestDB();

describe('Phase 8 - Room moderation', () => {
  let host;
  let hostToken;
  let listener;
  let listenerToken;
  let secondListener;
  let secondListenerToken;
  let admin;
  let adminToken;
  let room;
  let server;
  let ioServer;
  let serverPort;

  beforeEach(async () => {
    const hostAuth = await createTestUser({ name: 'Room Host', username: 'moderator_host' });
    host = hostAuth.user;
    hostToken = hostAuth.accessToken;
    const listenerAuth = await createTestUser({ name: 'Listener', username: 'moderated_listener' });
    listener = listenerAuth.user;
    listenerToken = listenerAuth.accessToken;
    const secondListenerAuth = await createTestUser({
      name: 'Second Listener',
      username: 'second_listener',
    });
    secondListener = secondListenerAuth.user;
    secondListenerToken = secondListenerAuth.accessToken;
    const adminAuth = await createTestUser({
      name: 'Platform Admin',
      username: 'platform_admin',
      role: 'admin',
    });
    admin = adminAuth.user;
    adminToken = adminAuth.accessToken;

    room = await Room.create({
      title: 'Moderation Test Room',
      code: `JAM-${Math.random().toString(16).slice(2, 8).toUpperCase()}`,
      host: host._id,
      isPublic: true,
      participants: [
        { user: host._id, role: 'host' },
        { user: listener._id, role: 'listener' },
        { user: secondListener._id, role: 'listener' },
      ],
    });
    await RoomParticipant.create([
      { room: room._id, user: host._id, role: 'host', isActive: true },
      { room: room._id, user: listener._id, role: 'listener', isActive: true },
      { room: room._id, user: secondListener._id, role: 'listener', isActive: true },
    ]);
  });

  beforeAll((done) => {
    server = http.createServer(app);
    ioServer = initSocket(server);
    registerSockets(ioServer);
    server.listen(0, () => {
      serverPort = server.address().port;
      done();
    });
  });

  afterAll((done) => {
    syncEngine.stopSyncEngine();
    ioServer?.close();
    server.close(done);
  });

  afterEach(() => {
    syncEngine.stopSyncEngine();
  });

  it('promotes a listener to co-host and enforces moderation hierarchy', async () => {
    const promoted = await request(app)
      .put(`/api/v1/rooms/${room._id}/participants/${listener._id}/role`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({ role: 'co-host' });
    expect(promoted.status).toBe(200);
    expect(promoted.body.data.participant.role).toBe('co-host');

    const muted = await request(app)
      .post(`/api/v1/rooms/${room._id}/moderation/mute`)
      .set('Authorization', `Bearer ${listenerToken}`)
      .send({ userId: secondListener._id.toString(), durationMin: 15 });
    expect(muted.status).toBe(200);
    expect(muted.body.data).toMatchObject({ muted: true, userId: secondListener._id.toString() });

    const mutedChat = await request(app)
      .post(`/api/v1/rooms/${room._id}/messages`)
      .set('Authorization', `Bearer ${secondListenerToken}`)
      .send({ text: 'I should not be able to chat while muted.' });
    expect(mutedChat.status).toBe(403);

    const selfModeration = await request(app)
      .post(`/api/v1/rooms/${room._id}/moderation/kick`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({ userId: host._id.toString(), reason: 'self target' });
    expect(selfModeration.status).toBe(400);

    const adminTarget = await request(app)
      .post(`/api/v1/rooms/${room._id}/moderation/kick`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({ userId: admin._id.toString(), reason: 'admin target' });
    expect(adminTarget.status).toBe(403);

    const unmuted = await request(app)
      .post(`/api/v1/rooms/${room._id}/moderation/mute`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({ userId: secondListener._id.toString(), unmute: true });
    expect(unmuted.status).toBe(200);
    expect(unmuted.body.data).toMatchObject({ muted: false, mutedUntil: null });
  });

  it('bans and unbans a user and applies enforcement to room joining', async () => {
    const banned = await request(app)
      .post(`/api/v1/rooms/${room._id}/moderation/ban`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({ userId: listener._id.toString(), reason: 'Repeated disruption' });
    expect(banned.status).toBe(200);
    expect(banned.body.data.banned).toBe(true);

    const socket = {
      id: 'room-banned-socket',
      handshake: {
        auth: { token: listenerToken, roomId: room._id.toString() },
        headers: {},
      },
      data: {},
    };
    const socketError = await new Promise((resolve) => socketAuth(socket, resolve));
    expect(socketError).toBeInstanceOf(Error);
    expect(socketError.message).toMatch(/banned from joining this room/i);

    const deniedJoin = await request(app)
      .post(`/api/v1/rooms/${room._id}/join`)
      .set('Authorization', `Bearer ${listenerToken}`)
      .send({});
    expect(deniedJoin.status).toBe(403);

    const unbanned = await request(app)
      .post(`/api/v1/rooms/${room._id}/moderation/ban`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({ userId: listener._id.toString(), unban: true });
    expect(unbanned.status).toBe(200);
    expect(unbanned.body.data.banned).toBe(false);

    const allowedJoin = await request(app)
      .post(`/api/v1/rooms/${room._id}/join`)
      .set('Authorization', `Bearer ${listenerToken}`)
      .send({});
    expect(allowedJoin.status).toBe(200);
  });

  it('broadcasts a kick event and force-disconnects the kicked participant socket', async () => {
    const socket = ioClient(`http://localhost:${serverPort}`, {
      auth: { token: listenerToken },
      transports: ['websocket'],
    });
    await new Promise((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('connect_error', reject);
    });
    const joined = await new Promise((resolve) => {
      socket.emit('room:join', { roomId: room._id.toString() }, resolve);
    });
    expect(joined.success).toBe(true);

    const kickedEvent = new Promise((resolve) => socket.once('moderation:kicked', resolve));
    const disconnected = new Promise((resolve) => socket.once('disconnect', resolve));
    const response = await request(app)
      .post(`/api/v1/rooms/${room._id}/moderation/kick`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({ userId: listener._id.toString(), reason: 'Disruptive behavior' });
    expect(response.status).toBe(200);
    await expect(kickedEvent).resolves.toMatchObject({ userId: listener._id.toString() });
    await expect(disconnected).resolves.toBe('io server disconnect');
    socket.close();
  });

  it('accepts participant reports and lets moderators resolve or escalate them', async () => {
    const submitted = await request(app)
      .post(`/api/v1/rooms/${room._id}/reports`)
      .set('Authorization', `Bearer ${listenerToken}`)
      .send({
        targetType: 'user',
        targetId: secondListener._id.toString(),
        reason: 'Harassing messages',
        details: 'Repeated direct messages after being asked to stop.',
      });
    expect(submitted.status).toBe(201);
    const reportId = submitted.body.data.report._id;

    const forbiddenList = await request(app)
      .get(`/api/v1/rooms/${room._id}/reports`)
      .set('Authorization', `Bearer ${listenerToken}`);
    expect(forbiddenList.status).toBe(403);

    const listed = await request(app)
      .get(`/api/v1/rooms/${room._id}/reports?page=1&limit=10`)
      .set('Authorization', `Bearer ${hostToken}`);
    expect(listed.status).toBe(200);
    expect(listed.body.data.reports).toHaveLength(1);
    expect(listed.body.meta.totalCount).toBe(1);

    const escalated = await request(app)
      .patch(`/api/v1/rooms/${room._id}/reports/${reportId}`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({ actionTaken: 'Needs platform review', escalateToAdmin: true });
    expect(escalated.status).toBe(200);
    expect(escalated.body.data.report).toMatchObject({
      status: 'reviewed',
      escalatedToAdmin: true,
      actionTaken: 'Needs platform review',
    });

    const resolved = await request(app)
      .patch(`/api/v1/rooms/${room._id}/reports/${reportId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ actionTaken: 'Warning issued', status: 'resolved' });
    expect(resolved.status).toBe(200);
    expect(resolved.body.data.report.status).toBe('resolved');
    expect(await Report.countDocuments({ room: room._id })).toBe(1);
  });

  it('logs moderation, report, and role actions in the audit log', async () => {
    await request(app)
      .post(`/api/v1/rooms/${room._id}/moderation/kick`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({ userId: listener._id.toString(), reason: 'Disruptive behavior' })
      .expect(200);

    await request(app)
      .put(`/api/v1/rooms/${room._id}/participants/${secondListener._id}/role`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({ role: 'co-host' })
      .expect(200);

    const actions = await AuditLog.find({ entityId: room._id.toString() }).distinct('action');
    expect(actions).toEqual(
      expect.arrayContaining(['room.kicked', 'room.participant_role_changed'])
    );
  });
});
