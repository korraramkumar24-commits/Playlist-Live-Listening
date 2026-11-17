const request = require('supertest');
const app = require('../src/app');
const Room = require('../src/models/Room');
const RoomParticipant = require('../src/models/RoomParticipant');
const Track = require('../src/models/Track');
const ListenSession = require('../src/models/ListenSession');
const ChatMessage = require('../src/models/ChatMessage');
const Tip = require('../src/models/Tip');
const DailyStats = require('../src/models/DailyStats');
const analyticsService = require('../src/services/analyticsService');
const listenSessionService = require('../src/services/listenSessionService');
const { runDailyRollup } = require('../src/services/dailyStatsService');
const { setupTestDB, createTestUser } = require('./helpers');

setupTestDB();

describe('Phase 10 - Listening analytics', () => {
  let host;
  let hostToken;
  let listener;
  let listenerToken;
  let room;
  let track;
  let nextTrack;

  beforeEach(async () => {
    const hostAuth = await createTestUser({ username: 'analytics_host' });
    host = hostAuth.user;
    hostToken = hostAuth.accessToken;
    const listenerAuth = await createTestUser({ username: 'analytics_listener' });
    listener = listenerAuth.user;
    listenerToken = listenerAuth.accessToken;

    track = await Track.create({
      title: 'Session Track',
      artist: 'Analytics Artist',
      genre: 'Ambient',
      durationMs: 180000,
      uri: 'test:analytics:track',
    });
    nextTrack = await Track.create({
      title: 'Next Session Track',
      artist: 'Analytics Artist',
      genre: 'Ambient',
      durationMs: 180000,
      uri: 'test:analytics:next',
    });
    room = await Room.create({
      title: 'Analytics Room',
      code: `JAM-${Math.random().toString(16).slice(2, 8).toUpperCase()}`,
      host: host._id,
      playbackState: {
        currentTrack: track._id,
        isPlaying: true,
        startedAtServerTime: Date.now(),
      },
      participants: [
        { user: host._id, role: 'host' },
        { user: listener._id, role: 'listener' },
      ],
    });
    await RoomParticipant.create([
      { room: room._id, user: host._id, role: 'host', isActive: true },
      { room: room._id, user: listener._id, role: 'listener', isActive: true },
    ]);
  });

  it('records heartbeats from server playback state, bounds elapsed time, and segments track changes', async () => {
    const first = await request(app)
      .post('/api/v1/analytics/sessions/heartbeat')
      .set('Authorization', `Bearer ${listenerToken}`)
      .send({ roomId: room._id, trackId: nextTrack._id });
    expect(first.status).toBe(200);
    expect(first.body.data.session.trackId).toBe(track._id.toString());

    const active = await ListenSession.findById(first.body.data.session.sessionId);
    expect(active.endedAt).toBeNull();
    active.lastHeartbeatAt = new Date(Date.now() - 15_000);
    await active.save();

    const second = await listenSessionService.heartbeat({ roomId: room._id }, listener);
    expect(second.durationSec).toBeGreaterThanOrEqual(14);
    expect(second.durationSec).toBeLessThanOrEqual(15);

    room.playbackState.currentTrack = nextTrack._id;
    await room.save();
    const third = await listenSessionService.heartbeat({ roomId: room._id }, listener);
    const [oldSession, newSession] = await ListenSession.find({ user: listener._id }).sort({
      startedAt: 1,
    });
    expect(oldSession.endedAt).toBeInstanceOf(Date);
    expect(newSession._id.toString()).toBe(third.sessionId.toString());
    expect(newSession.visitId).toBe(oldSession.visitId);
    expect(third.trackId.toString()).toBe(nextTrack._id.toString());
  });

  it('requires authentication, validates heartbeats, and limits room analytics to host/admin', async () => {
    const unauthenticated = await request(app)
      .post('/api/v1/analytics/sessions/heartbeat')
      .send({ roomId: room._id });
    expect(unauthenticated.status).toBe(401);

    const invalid = await request(app)
      .post('/api/v1/analytics/sessions/heartbeat')
      .set('Authorization', `Bearer ${listenerToken}`)
      .send({});
    expect(invalid.status).toBe(400);

    const forbidden = await request(app)
      .get(`/api/v1/analytics/rooms/${room._id}`)
      .set('Authorization', `Bearer ${listenerToken}`);
    expect(forbidden.status).toBe(403);
  });

  it('returns personal analytics and aggregates idempotent daily room/global rollups', async () => {
    const startedAt = new Date(Date.now() - 60_000);
    await ListenSession.create({
      user: listener._id,
      room: room._id,
      track: track._id,
      visitId: 'daily-visit',
      startedAt,
      joinedAt: startedAt,
      lastHeartbeatAt: startedAt,
      endedAt: new Date(),
      durationSec: 120,
      durationSeconds: 120,
    });
    await ChatMessage.create({
      room: room._id,
      user: listener._id,
      content: 'Great set!',
      type: 'user',
    });
    await Tip.create({
      sender: listener._id,
      recipient: host._id,
      room: room._id,
      amount: 500,
      provider: 'razorpay',
      status: 'succeeded',
    });

    const personal = await request(app)
      .get('/api/v1/analytics/me?range=7d')
      .set('Authorization', `Bearer ${listenerToken}`);
    expect(personal.status).toBe(200);
    expect(personal.body.data.listenTimeSec).toBe(120);
    expect(personal.body.data.roomsJoined).toBe(1);
    expect(personal.body.data.topArtists[0].artist).toBe('Analytics Artist');

    const date = new Date();
    await runDailyRollup(date);
    await runDailyRollup(date);
    const roomRollup = await DailyStats.findOne({
      date: new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())),
      scope: 'room',
      scopeId: room._id.toString(),
    });
    const globalRollup = await DailyStats.findOne({ scope: 'global', scopeId: 'global' });
    expect(roomRollup.listenTimeSec).toBe(120);
    expect(roomRollup.chatCount).toBe(1);
    expect(roomRollup.tipAmount).toBe(500);
    expect(globalRollup.sessionCount).toBe(1);
    expect(await DailyStats.countDocuments({ scope: 'room', scopeId: room._id.toString() })).toBe(
      1
    );

    const roomAnalytics = await analyticsService.getRoomAnalytics(room._id, host);
    expect(roomAnalytics.uniqueListeners).toBe(1);
    expect(roomAnalytics.peakListeners).toBe(1);
    expect(roomAnalytics.chatCount).toBe(1);
    expect(roomAnalytics.tips.totalAmountPaise).toBe(500);
  });
});
