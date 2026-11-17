const request = require('supertest');
const http = require('http');
const ioClient = require('socket.io-client');
const app = require('../src/app');
const { initSocket } = require('../src/config/socket');
const registerSockets = require('../src/sockets');
const Room = require('../src/models/Room');
const RoomParticipant = require('../src/models/RoomParticipant');
const Track = require('../src/models/Track');
const Ban = require('../src/models/Ban');
const { setupTestDB, createTestUser } = require('./helpers');
const syncEngine = require('../src/services/syncEngine');

setupTestDB();

describe('Phase 2 - Rooms and Socket.io Sync Engine', () => {
  let hostUser;
  let hostToken;
  let listenerUser;
  let listenerToken;
  let bannedUser;
  let bannedToken;
  let sampleTrack;
  let secondTrack;

  // Real HTTP server & Socket.io for socket integration tests
  let server;
  let ioServer;
  let serverPort;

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
    if (ioServer) {
      ioServer.close();
    }
    server.close(done);
  });

  beforeEach(async () => {
    const hostAuth = await createTestUser({ name: 'Host DJ', username: 'hostdj' });
    hostUser = hostAuth.user;
    hostToken = hostAuth.accessToken;

    const listenerAuth = await createTestUser({
      name: 'Party Listener',
      username: 'partylistener',
    });
    listenerUser = listenerAuth.user;
    listenerToken = listenerAuth.accessToken;

    const bannedAuth = await createTestUser({ name: 'Troublemaker', username: 'trouble' });
    bannedUser = bannedAuth.user;
    bannedToken = bannedAuth.accessToken;

    sampleTrack = await Track.create({
      title: 'Midnight City',
      artist: 'M83',
      durationMs: 243000,
      uri: 'spotify:track:midnightcity',
      addedBy: hostUser._id,
    });

    secondTrack = await Track.create({
      title: 'Genesis',
      artist: 'Justice',
      durationMs: 234000,
      uri: 'spotify:track:genesis',
      addedBy: hostUser._id,
    });
  });

  describe('REST Endpoints 1 to 4: Room Creation, Details, Updates, and Deletion', () => {
    it('1. POST /api/v1/rooms - should create a room with all Phase 2 fields and make creator host', async () => {
      const res = await request(app)
        .post('/api/v1/rooms')
        .set('Authorization', `Bearer ${hostToken}`)
        .send({
          title: 'Synthwave Night Live',
          description: 'Live synth vibes and retro waves',
          type: 'music',
          genres: ['Synthwave', 'Electronic', 'Retrowave'],
          isPublic: true,
          maxParticipants: 40,
          chatEnabled: true,
          queueMode: 'vote',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      const room = res.body.data.room;
      expect(room.title).toBe('Synthwave Night Live');
      expect(room.type).toBe('music');
      expect(room.genres).toContain('Synthwave');
      expect(room.isPublic).toBe(true);
      expect(room.queueMode).toBe('vote');
      expect(room.code).toMatch(/^JAM-[A-F0-9]{6}$/);
      expect(room.inviteCode).toBe(room.code);
      expect(room.host._id).toBe(hostUser._id.toString());

      // Verify creator persisted in RoomParticipant collection as host
      const participant = await RoomParticipant.findOne({
        room: room._id,
        user: hostUser._id,
        isActive: true,
      });
      expect(participant).toBeDefined();
      expect(participant.role).toBe('host');
    });

    it('2. GET /api/v1/rooms/:roomId - should return details and live participant count', async () => {
      const room = await Room.create({
        title: 'Lofi Chill Lounge',
        code: 'JAM-LOFI01',
        host: hostUser._id,
        participants: [
          { user: hostUser._id, role: 'host' },
          { user: listenerUser._id, role: 'listener' },
        ],
      });

      await RoomParticipant.create([
        { room: room._id, user: hostUser._id, role: 'host', isActive: true },
        { room: room._id, user: listenerUser._id, role: 'listener', isActive: true },
      ]);

      const res = await request(app)
        .get(`/api/v1/rooms/${room._id}`)
        .set('Authorization', `Bearer ${hostToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.room.title).toBe('Lofi Chill Lounge');
      expect(res.body.data.room.liveParticipantCount).toBe(2);
      expect(res.body.data.room.userRoomRole).toBe('host');
    });

    it('3. PUT /api/v1/rooms/:roomId - should update settings when called by host, but forbid listener', async () => {
      const room = await Room.create({
        title: 'Old Title',
        code: 'JAM-UPDATE',
        host: hostUser._id,
        participants: [{ user: hostUser._id, role: 'host' }],
      });

      // Listener attempts update -> 403 Forbidden
      const forbidRes = await request(app)
        .put(`/api/v1/rooms/${room._id}`)
        .set('Authorization', `Bearer ${listenerToken}`)
        .send({ title: 'Hacked Title' });
      expect(forbidRes.status).toBe(403);

      // Host updates room settings
      const updateRes = await request(app)
        .put(`/api/v1/rooms/${room._id}`)
        .set('Authorization', `Bearer ${hostToken}`)
        .send({
          title: 'Brand New Cyberpunk Lounge',
          description: 'Updated description for the party',
          maxParticipants: 80,
          queueMode: 'open',
          chatEnabled: false,
        });

      expect(updateRes.status).toBe(200);
      expect(updateRes.body.success).toBe(true);
      expect(updateRes.body.data.room.title).toBe('Brand New Cyberpunk Lounge');
      expect(updateRes.body.data.room.settings.maxParticipants).toBe(80);
      expect(updateRes.body.data.room.settings.chatEnabled).toBe(false);
    });

    it('4. DELETE /api/v1/rooms/:roomId - should close room when requested by host', async () => {
      const room = await Room.create({
        title: 'Temporary Room',
        code: 'JAM-CLOSE1',
        host: hostUser._id,
        participants: [{ user: hostUser._id, role: 'host' }],
      });

      const res = await request(app)
        .delete(`/api/v1/rooms/${room._id}`)
        .set('Authorization', `Bearer ${hostToken}`);

      expect(res.status).toBe(200);
      expect(res.body.message).toMatch(/closed successfully/i);

      const closedRoom = await Room.findById(room._id);
      expect(closedRoom.isActive).toBe(false);
      expect(closedRoom.closedAt).toBeDefined();
    });
  });

  describe('REST Endpoints 5 to 7: Join, Leave, Playback Control, and Extra State Snapshot', () => {
    let testRoom;

    beforeEach(async () => {
      testRoom = await Room.create({
        title: 'Playback Sync Laboratory',
        code: 'JAM-SYNC99',
        host: hostUser._id,
        maxParticipants: 2, // Low capacity to test limit enforcement
        isPublic: true,
        participants: [{ user: hostUser._id, role: 'host' }],
        playbackState: {
          currentTrack: sampleTrack._id,
          isPlaying: false,
          positionMs: 0,
          startedAtServerTime: null,
          lastUpdatedAt: new Date(),
        },
        queue: [
          {
            track: secondTrack._id,
            addedBy: hostUser._id,
            votes: [],
            voteCount: 0,
          },
        ],
      });
      await RoomParticipant.create({
        room: testRoom._id,
        user: hostUser._id,
        role: 'host',
        isActive: true,
      });
    });

    it('5. POST /api/v1/rooms/:roomId/join - should allow join, persist participant, and enforce capacity & bans', async () => {
      // Join successfully
      const joinRes = await request(app)
        .post(`/api/v1/rooms/${testRoom._id}/join`)
        .set('Authorization', `Bearer ${listenerToken}`);

      expect(joinRes.status).toBe(200);
      expect(joinRes.body.data.room.activeParticipantsCount).toBe(2);

      // Verify persisted in RoomParticipant
      const participant = await RoomParticipant.findOne({
        room: testRoom._id,
        user: listenerUser._id,
        isActive: true,
      });
      expect(participant).toBeDefined();
      expect(participant.role).toBe('listener');

      // Test Capacity Enforcement: room max is 2, current is 2. Next join must be rejected with 400
      const extraAuth = await createTestUser();
      const capacityRes = await request(app)
        .post(`/api/v1/rooms/${testRoom._id}/join`)
        .set('Authorization', `Bearer ${extraAuth.accessToken}`);

      expect(capacityRes.status).toBe(400);
      expect(capacityRes.body.message).toMatch(/maximum participant limit/i);

      // Test Ban Rejection: banned user must be rejected with 403
      await Ban.create({
        room: testRoom._id,
        user: bannedUser._id,
        bannedBy: hostUser._id,
        reason: 'Spamming chat',
        isActive: true,
      });

      const banRes = await request(app)
        .post(`/api/v1/rooms/${testRoom._id}/join`)
        .set('Authorization', `Bearer ${bannedToken}`);

      expect(banRes.status).toBe(403);
      expect(banRes.body.message).toMatch(/banned from this listening party/i);
    });

    it('6. POST /api/v1/rooms/:roomId/leave - should remove participant and update RoomParticipant status', async () => {
      // First join
      await request(app)
        .post(`/api/v1/rooms/${testRoom._id}/join`)
        .set('Authorization', `Bearer ${listenerToken}`);

      // Now leave
      const leaveRes = await request(app)
        .post(`/api/v1/rooms/${testRoom._id}/leave`)
        .set('Authorization', `Bearer ${listenerToken}`);

      expect(leaveRes.status).toBe(200);
      expect(leaveRes.body.message).toMatch(/left room successfully/i);

      const participant = await RoomParticipant.findOne({
        room: testRoom._id,
        user: listenerUser._id,
      });
      expect(participant.isActive).toBe(false);
    });

    it('7. POST /api/v1/rooms/:roomId/playback - should update play, seek with positionMs, and skip', async () => {
      // Play
      const playRes = await request(app)
        .post(`/api/v1/rooms/${testRoom._id}/playback`)
        .set('Authorization', `Bearer ${hostToken}`)
        .send({ action: 'play' });

      expect(playRes.status).toBe(200);
      expect(playRes.body.data.playbackState.isPlaying).toBe(true);

      // Seek with positionMs
      const seekRes = await request(app)
        .post(`/api/v1/rooms/${testRoom._id}/playback`)
        .set('Authorization', `Bearer ${hostToken}`)
        .send({ action: 'seek', positionMs: 45000 });

      expect(seekRes.status).toBe(200);
      expect(seekRes.body.data.playbackState.positionMs).toBe(45000);
      expect(seekRes.body.data.playbackState.authoritativePosition).toBe(45);

      // Skip to next track
      const skipRes = await request(app)
        .post(`/api/v1/rooms/${testRoom._id}/playback`)
        .set('Authorization', `Bearer ${hostToken}`)
        .send({ action: 'skip' });

      expect(skipRes.status).toBe(200);
      expect(skipRes.body.data.playbackState.currentTrack._id).toBe(secondTrack._id.toString());
      expect(skipRes.body.data.playbackState.positionMs).toBe(0);
    });

    it('8. Extra: GET /api/v1/rooms/:roomId/state - should return complete late-joiner snapshot', async () => {
      const res = await request(app)
        .get(`/api/v1/rooms/${testRoom._id}/state`)
        .set('Authorization', `Bearer ${listenerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty('currentTrack');
      expect(res.body.data).toHaveProperty('positionMs');
      expect(res.body.data).toHaveProperty('isPlaying');
      expect(res.body.data).toHaveProperty('serverTime');
      expect(res.body.data).toHaveProperty('queue');
    });
  });

  describe('Real-Time Socket.io Synchronization Engine', () => {
    let socketHost;
    let socketListener;
    let activeRoom;

    beforeEach(async () => {
      activeRoom = await Room.create({
        title: 'Socket Live Sync Room',
        code: 'JAM-SOCK01',
        host: hostUser._id,
        isPublic: true,
        participants: [
          { user: hostUser._id, role: 'host' },
          { user: listenerUser._id, role: 'listener' },
        ],
        playbackState: {
          currentTrack: sampleTrack._id,
          isPlaying: false,
          positionMs: 0,
        },
      });

      await RoomParticipant.create([
        { room: activeRoom._id, user: hostUser._id, role: 'host', isActive: true },
        { room: activeRoom._id, user: listenerUser._id, role: 'listener', isActive: true },
      ]);
    });

    afterEach(() => {
      if (socketHost && socketHost.connected) socketHost.disconnect();
      if (socketListener && socketListener.connected) socketListener.disconnect();
    });

    it('should connect clients, perform clock sync:ping -> sync:pong, and join room:state', (done) => {
      const serverUrl = `http://localhost:${serverPort}`;

      socketHost = ioClient(serverUrl, {
        auth: { token: hostToken },
        transports: ['websocket'],
      });

      socketHost.on('connect', () => {
        // Test sync:ping
        socketHost.emit('sync:ping', { clientTime: Date.now() }, (pong) => {
          expect(pong).toHaveProperty('serverTime');
          expect(pong.serverTime).toBeGreaterThan(0);

          // Test room:join
          socketHost.emit('room:join', { roomId: activeRoom._id }, (joinRes) => {
            expect(joinRes.success).toBe(true);
            expect(joinRes.room.title).toBe('Socket Live Sync Room');
            done();
          });
        });
      });
    });

    it('should enforce private-room invite checks and require socket membership for playback controls', (done) => {
      const serverUrl = `http://localhost:${serverPort}`;
      const privateRoomPromise = Room.create({
        title: 'Invite Only Room',
        code: 'JAM-PRIVATE1',
        inviteCode: 'JAM-INVITE1',
        host: hostUser._id,
        isPublic: false,
        isPrivate: true,
        participants: [{ user: hostUser._id, role: 'host' }],
      });

      privateRoomPromise
        .then(async (privateRoom) => {
          await RoomParticipant.create({
            room: privateRoom._id,
            user: hostUser._id,
            role: 'host',
            isActive: true,
          });
          const privateState = await request(app)
            .get(`/api/v1/rooms/${privateRoom._id}/state`)
            .set('Authorization', `Bearer ${listenerToken}`);
          expect(privateState.status).toBe(403);

          socketListener = ioClient(serverUrl, {
            auth: { token: listenerToken },
            transports: ['websocket'],
          });

          socketListener.on('connect', () => {
            socketListener.emit('room:join', { roomId: privateRoom._id }, (joinResult) => {
              expect(joinResult.success).toBe(false);

              socketListener.emit(
                'playback:control',
                { roomId: activeRoom._id, action: 'play' },
                (controlResult) => {
                  expect(controlResult.success).toBe(false);
                  expect(controlResult.statusCode).toBe(403);
                  done();
                }
              );
            });
          });
        })
        .catch(done);
    });

    it('should broadcast playback:update to room listeners on host playback:control and reject unauthorized listeners', (done) => {
      const serverUrl = `http://localhost:${serverPort}`;

      socketHost = ioClient(serverUrl, {
        auth: { token: hostToken },
        transports: ['websocket'],
      });

      socketListener = ioClient(serverUrl, {
        auth: { token: listenerToken },
        transports: ['websocket'],
      });

      let hostJoined = false;
      let listenerJoined = false;

      const checkBothJoined = () => {
        if (hostJoined && listenerJoined) {
          // 1. Verify unauthorized listener control attempt is rejected with 403
          socketListener.emit(
            'playback:control',
            { roomId: activeRoom._id, action: 'play' },
            (res) => {
              expect(res.success).toBe(false);
              expect(res.statusCode).toBe(403);

              // 2. Host emits valid playback:control
              socketHost.emit(
                'playback:control',
                { roomId: activeRoom._id, action: 'play' },
                (hostRes) => {
                  expect(hostRes.success).toBe(true);
                }
              );
            }
          );
        }
      };

      socketListener.once('playback:update', (update) => {
        expect(update.action).toBe('play');
        expect(update.isPlaying).toBe(true);
        expect(update).toHaveProperty('serverTime');
        done();
      });

      socketHost.on('connect', () => {
        socketHost.emit('room:join', { roomId: activeRoom._id }, () => {
          hostJoined = true;
          checkBothJoined();
        });
      });

      socketListener.on('connect', () => {
        socketListener.emit('room:join', { roomId: activeRoom._id }, () => {
          listenerJoined = true;
          checkBothJoined();
        });
      });
    });
  });
});
