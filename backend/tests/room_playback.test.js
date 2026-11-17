const request = require('supertest');
const app = require('../src/app');
const { setupTestDB, createTestUser } = require('./helpers');
const Track = require('../src/models/Track');
const Room = require('../src/models/Room');

setupTestDB();

describe('Jam Room & Authoritative Playback Endpoints (/api/v1/rooms)', () => {
  let hostUser;
  let hostToken;
  let listenerUser;
  let listenerToken;
  let sampleTrack;
  let secondTrack;

  beforeEach(async () => {
    const hostAuth = await createTestUser({ name: 'DJ Host' });
    hostUser = hostAuth.user;
    hostToken = hostAuth.accessToken;

    const listenerAuth = await createTestUser({ name: 'Party Listener' });
    listenerUser = listenerAuth.user;
    listenerToken = listenerAuth.accessToken;

    sampleTrack = await Track.create({
      title: 'Get Lucky',
      artist: 'Daft Punk',
      durationMs: 240000, // 240s
      uri: 'spotify:track:getlucky',
      addedBy: hostUser._id,
    });

    secondTrack = await Track.create({
      title: 'One More Time',
      artist: 'Daft Punk',
      durationMs: 320000, // 320s
      uri: 'spotify:track:onemoretime',
      addedBy: hostUser._id,
    });
  });

  describe('Room Lifecycle & Roles', () => {
    it('should create a room with unique code and set creator as host', async () => {
      const res = await request(app)
        .post('/api/v1/rooms')
        .set('Authorization', `Bearer ${hostToken}`)
        .send({
          name: 'Weekend Electronic Jam',
          description: 'Non-stop French house',
          isPrivate: false,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.room.code).toMatch(/^JAM-[A-F0-9]{6}$/);
      expect(res.body.data.room.host._id).toBe(hostUser._id.toString());
      expect(res.body.data.room.participants[0].role).toBe('host');
    });

    it('should allow another user to join the room as listener', async () => {
      const room = await Room.create({
        name: 'Chill Room',
        code: 'JAM-TEST01',
        host: hostUser._id,
        participants: [{ user: hostUser._id, role: 'host' }],
      });

      const res = await request(app)
        .post('/api/v1/rooms/join')
        .set('Authorization', `Bearer ${listenerToken}`)
        .send({ codeOrId: room.code });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.room.activeParticipantsCount).toBe(2);
      expect(res.body.data.room.userRoomRole).toBe('listener');
    });
  });

  describe('Authoritative Server Playback Engine', () => {
    let testRoom;

    beforeEach(async () => {
      testRoom = await Room.create({
        name: 'Playback Sync Lab',
        code: 'JAM-SYNC01',
        host: hostUser._id,
        participants: [
          { user: hostUser._id, role: 'host' },
          { user: listenerUser._id, role: 'listener' },
        ],
        playbackState: {
          currentTrack: sampleTrack._id,
          isPlaying: false,
          seekPosition: 0,
          lastUpdatedAt: new Date(),
        },
      });
    });

    it('should allow host to play track and update authoritative timestamp', async () => {
      const res = await request(app)
        .post(`/api/v1/rooms/${testRoom._id}/playback`)
        .set('Authorization', `Bearer ${hostToken}`)
        .send({ action: 'play' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.playbackState.isPlaying).toBe(true);
    });

    it('should forbid listener from controlling playback without co-host role', async () => {
      const res = await request(app)
        .post(`/api/v1/rooms/${testRoom._id}/playback`)
        .set('Authorization', `Bearer ${listenerToken}`)
        .send({ action: 'play' });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/Forbidden.*cannot perform this action/i);
    });

    it('should calculate authoritative elapsed position accurately on getRoom', async () => {
      // Set room as playing 10 seconds ago
      const tenSecondsAgo = new Date(Date.now() - 10000);
      testRoom.playbackState.isPlaying = true;
      testRoom.playbackState.seekPosition = 5;
      testRoom.playbackState.lastUpdatedAt = tenSecondsAgo;
      await testRoom.save();

      const res = await request(app)
        .get(`/api/v1/rooms/${testRoom.code}`)
        .set('Authorization', `Bearer ${hostToken}`);

      expect(res.status).toBe(200);
      // Expected position: 5s + ~10s = ~15s (within tolerances)
      const authoritativePos = res.body.data.room.playbackState.authoritativePosition;
      expect(authoritativePos).toBeGreaterThanOrEqual(14.5);
      expect(authoritativePos).toBeLessThanOrEqual(16.5);
    });

    it('should clamp seek position to track maximum duration', async () => {
      const res = await request(app)
        .post(`/api/v1/rooms/${testRoom._id}/playback`)
        .set('Authorization', `Bearer ${hostToken}`)
        .send({ action: 'seek', position: 9999 });

      expect(res.status).toBe(200);
      // Sample track is 240,000ms = 240s
      expect(res.body.data.playbackState.seekPosition).toBe(240);
    });
  });

  describe('Collaborative Queue & Voting', () => {
    let testRoom;

    beforeEach(async () => {
      testRoom = await Room.create({
        name: 'Queue Lab',
        code: 'JAM-QUEUE1',
        host: hostUser._id,
        participants: [
          { user: hostUser._id, role: 'host' },
          { user: listenerUser._id, role: 'listener' },
        ],
        playbackState: {
          currentTrack: sampleTrack._id,
          isPlaying: true,
          seekPosition: 0,
        },
        queue: [
          {
            track: secondTrack._id,
            addedBy: listenerUser._id,
            votes: [],
            voteCount: 0,
          },
        ],
      });
    });

    it('should allow listeners to upvote a song in the queue and auto-sort', async () => {
      const queueItemId = testRoom.queue[0]._id;

      const res = await request(app)
        .post(`/api/v1/rooms/${testRoom._id}/queue/${queueItemId}/vote`)
        .set('Authorization', `Bearer ${listenerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.hasVoted).toBe(true);
      expect(res.body.data.voteCount).toBe(1);
    });

    it('should register skip votes and advance track when threshold is met', async () => {
      // 2 participants, threshold 0.5 -> 1 vote skips
      testRoom.settings.voteToSkipThreshold = 0.5;
      await testRoom.save();

      const res = await request(app)
        .post(`/api/v1/rooms/${testRoom._id}/skip-vote`)
        .set('Authorization', `Bearer ${listenerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.skipped).toBe(true);
    });
  });
});
