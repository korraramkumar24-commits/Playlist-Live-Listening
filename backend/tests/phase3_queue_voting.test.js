const request = require('supertest');
const http = require('http');
const ioClient = require('socket.io-client');
const app = require('../src/app');
const { initSocket } = require('../src/config/socket');
const registerSockets = require('../src/sockets');
const Room = require('../src/models/Room');
const RoomParticipant = require('../src/models/RoomParticipant');
const QueueItem = require('../src/models/QueueItem');
const Vote = require('../src/models/Vote');
const Track = require('../src/models/Track');
const { setupTestDB, createTestUser } = require('./helpers');
const syncEngine = require('../src/services/syncEngine');

setupTestDB();

describe('Phase 3 - Collaborative Queue & Voting Engine', () => {
  let hostUser;
  let hostToken;
  let listenerUser;
  let listenerToken;
  let secondListenerUser;
  let secondListenerToken;

  let trackA;
  let trackB;
  let trackC;
  let trackD;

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
    const hostAuth = await createTestUser({ name: 'Queue Host', username: 'queuehost' });
    hostUser = hostAuth.user;
    hostToken = hostAuth.accessToken;

    const listenerAuth = await createTestUser({ name: 'Fan One', username: 'fanone' });
    listenerUser = listenerAuth.user;
    listenerToken = listenerAuth.accessToken;

    const secondListenerAuth = await createTestUser({ name: 'Fan Two', username: 'fantwo' });
    secondListenerUser = secondListenerAuth.user;
    secondListenerToken = secondListenerAuth.accessToken;

    trackA = await Track.create({
      title: 'Get Lucky',
      artist: 'Daft Punk',
      durationMs: 248000,
      uri: 'spotify:track:getlucky',
      addedBy: hostUser._id,
    });

    trackB = await Track.create({
      title: 'Starboy',
      artist: 'The Weeknd',
      durationMs: 230000,
      uri: 'spotify:track:starboy',
      addedBy: hostUser._id,
    });

    trackC = await Track.create({
      title: 'Instant Crush',
      artist: 'Daft Punk ft. Julian Casablancas',
      durationMs: 337000,
      uri: 'spotify:track:instantcrush',
      addedBy: hostUser._id,
    });

    trackD = await Track.create({
      title: 'Blinding Lights',
      artist: 'The Weeknd',
      durationMs: 200000,
      uri: 'spotify:track:blindinglights',
      addedBy: hostUser._id,
    });
  });

  describe('REST Endpoints 1 & 2: Queue Retrieval and Adding Tracks', () => {
    it('2. POST /api/v1/rooms/:roomId/queue - should add track by trackId or external metadata and auto-play if empty', async () => {
      const room = await Room.create({
        title: 'Fresh Room',
        code: 'JAM-FRESH1',
        host: hostUser._id,
        isPublic: true,
        participants: [
          { user: hostUser._id, role: 'host' },
          { user: listenerUser._id, role: 'listener' },
        ],
        playbackState: {
          currentTrack: null,
          isPlaying: false,
        },
      });

      await RoomParticipant.create([
        { room: room._id, user: hostUser._id, role: 'host', isActive: true },
        { room: room._id, user: listenerUser._id, role: 'listener', isActive: true },
      ]);

      // Adding when playback is empty should start playback as currentTrack
      const res1 = await request(app)
        .post(`/api/v1/rooms/${room._id}/queue`)
        .set('Authorization', `Bearer ${listenerToken}`)
        .send({ trackId: trackA._id.toString() });

      expect(res1.status).toBe(201);
      expect(res1.body.success).toBe(true);
      expect(res1.body.data.currentTrack._id.toString()).toBe(trackA._id.toString());

      // Next add should go into the queue
      const res2 = await request(app)
        .post(`/api/v1/rooms/${room._id}/queue`)
        .set('Authorization', `Bearer ${listenerToken}`)
        .send({ trackId: trackB._id.toString() });

      expect(res2.status).toBe(201);
      expect(res2.body.data.queue.length).toBe(1);
      expect(res2.body.data.queue[0].track._id.toString()).toBe(trackB._id.toString());

      // Add track via external metadata payload
      const res3 = await request(app)
        .post(`/api/v1/rooms/${room._id}/queue`)
        .set('Authorization', `Bearer ${listenerToken}`)
        .send({
          title: 'One More Time',
          artist: 'Daft Punk',
          durationMs: 320000,
          provider: 'spotify',
          externalId: 'ext_onemoretime',
          artwork: 'https://images.example.com/onemoretime.jpg',
        });

      expect(res3.status).toBe(201);
      expect(res3.body.data.queue.length).toBe(2);
      expect(res3.body.data.queueItem.track.title).toBe('One More Time');

      // Verify QueueItem document was created in DB
      const dbQueueItem = await QueueItem.findById(res3.body.data.queueItem._id);
      expect(dbQueueItem).not.toBeNull();
      expect(dbQueueItem.status).toBe('queued');
    });

    it('2. POST /api/v1/rooms/:roomId/queue - should reject duplicates, per-user limits, and host-only mode', async () => {
      const room = await Room.create({
        title: 'Strict Room',
        code: 'JAM-STRICT1',
        host: hostUser._id,
        isPublic: true,
        queueMode: 'host-only',
        settings: {
          queueMode: 'host-only',
          maxQueuePerUser: 1,
        },
        participants: [
          { user: hostUser._id, role: 'host' },
          { user: listenerUser._id, role: 'listener' },
        ],
        playbackState: {
          currentTrack: trackA._id,
          isPlaying: true,
        },
        queue: [
          {
            track: trackB._id,
            addedBy: hostUser._id,
            score: 0,
            voteCount: 0,
          },
        ],
      });

      await RoomParticipant.create([
        { room: room._id, user: hostUser._id, role: 'host', isActive: true },
        { room: room._id, user: listenerUser._id, role: 'listener', isActive: true },
      ]);

      // 1. Host-only mode check: listener adding track should be rejected with 403
      const listenerRes = await request(app)
        .post(`/api/v1/rooms/${room._id}/queue`)
        .set('Authorization', `Bearer ${listenerToken}`)
        .send({ trackId: trackC._id.toString() });

      expect(listenerRes.status).toBe(403);

      // Change queueMode to 'open'
      room.queueMode = 'open';
      room.settings.queueMode = 'open';
      await room.save();

      // 2. Duplicate check: trackA is already playing
      const dupPlayingRes = await request(app)
        .post(`/api/v1/rooms/${room._id}/queue`)
        .set('Authorization', `Bearer ${hostToken}`)
        .send({ trackId: trackA._id.toString() });

      expect(dupPlayingRes.status).toBe(400);
      expect(dupPlayingRes.body.message).toMatch(/already/i);

      // Duplicate check: trackB is already in queue
      const dupQueueRes = await request(app)
        .post(`/api/v1/rooms/${room._id}/queue`)
        .set('Authorization', `Bearer ${hostToken}`)
        .send({ trackId: trackB._id.toString() });

      expect(dupQueueRes.status).toBe(400);

      // 3. Per-user limit: listener adds 1 track (limit is 1)
      const addFirst = await request(app)
        .post(`/api/v1/rooms/${room._id}/queue`)
        .set('Authorization', `Bearer ${listenerToken}`)
        .send({ trackId: trackC._id.toString() });
      expect(addFirst.status).toBe(201);

      // Listener attempts to add a 2nd track -> rejected with 400
      const addSecond = await request(app)
        .post(`/api/v1/rooms/${room._id}/queue`)
        .set('Authorization', `Bearer ${listenerToken}`)
        .send({ trackId: trackD._id.toString() });
      expect(addSecond.status).toBe(400);
      expect(addSecond.body.message).toMatch(/limit/i);
    });

    it('1. GET /api/v1/rooms/:roomId/queue - should return queue ordered by score then addedAt', async () => {
      const room = await Room.create({
        title: 'Ordered Room',
        code: 'JAM-ORDER1',
        host: hostUser._id,
        isPublic: true,
        participants: [
          { user: hostUser._id, role: 'host' },
          { user: listenerUser._id, role: 'listener' },
        ],
        playbackState: {
          currentTrack: trackA._id,
          isPlaying: true,
        },
        queue: [
          {
            track: trackB._id,
            addedBy: hostUser._id,
            addedAt: new Date(Date.now() - 5000),
            score: 2,
            voteCount: 2,
            upvotes: 2,
            downvotes: 0,
          },
          {
            track: trackC._id,
            addedBy: listenerUser._id,
            addedAt: new Date(Date.now() - 10000),
            score: 5, // Higher score should be first
            voteCount: 5,
            upvotes: 5,
            downvotes: 0,
          },
          {
            track: trackD._id,
            addedBy: hostUser._id,
            addedAt: new Date(Date.now() - 1000),
            score: 2, // Same score as trackB, but added later -> should be after trackB
            voteCount: 2,
            upvotes: 2,
            downvotes: 0,
          },
        ],
      });

      await RoomParticipant.create([
        { room: room._id, user: hostUser._id, role: 'host', isActive: true },
        { room: room._id, user: listenerUser._id, role: 'listener', isActive: true },
      ]);

      const res = await request(app)
        .get(`/api/v1/rooms/${room._id}/queue`)
        .set('Authorization', `Bearer ${listenerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      const queue = res.body.data.queue;
      expect(queue.length).toBe(3);
      // trackC (score 5) must be 1st
      expect(queue[0].track._id.toString()).toBe(trackC._id.toString());
      // trackB (score 2, added earlier) must be 2nd
      expect(queue[1].track._id.toString()).toBe(trackB._id.toString());
      // trackD (score 2, added later) must be 3rd
      expect(queue[2].track._id.toString()).toBe(trackD._id.toString());

      const secondPageRes = await request(app)
        .get(`/api/v1/rooms/${room._id}/queue?page=2&limit=2`)
        .set('Authorization', `Bearer ${hostToken}`);
      expect(secondPageRes.status).toBe(200);
      expect(secondPageRes.body.data.queue).toHaveLength(1);
      expect(secondPageRes.body.meta).toMatchObject({
        page: 2,
        limit: 2,
        totalCount: 3,
        totalPages: 2,
      });
    });
  });

  describe('REST Endpoints 3, 4, 5, 6: Remove, Vote, Unvote, and Reorder', () => {
    let activeRoom;
    let item1;
    let item2;

    beforeEach(async () => {
      activeRoom = await Room.create({
        title: 'Voting Room',
        code: 'JAM-VOTE01',
        host: hostUser._id,
        isPublic: true,
        participants: [
          { user: hostUser._id, role: 'host' },
          { user: listenerUser._id, role: 'listener' },
          { user: secondListenerUser._id, role: 'listener' },
        ],
        playbackState: {
          currentTrack: trackA._id,
          isPlaying: true,
        },
        queue: [
          {
            track: trackB._id,
            addedBy: listenerUser._id,
            addedAt: new Date(),
            score: 0,
            upvotes: 0,
            downvotes: 0,
            voteCount: 0,
          },
          {
            track: trackC._id,
            addedBy: secondListenerUser._id,
            addedAt: new Date(),
            score: 0,
            upvotes: 0,
            downvotes: 0,
            voteCount: 0,
          },
        ],
      });

      item1 = activeRoom.queue[0];
      item2 = activeRoom.queue[1];

      await RoomParticipant.create([
        { room: activeRoom._id, user: hostUser._id, role: 'host', isActive: true },
        { room: activeRoom._id, user: listenerUser._id, role: 'listener', isActive: true },
        { room: activeRoom._id, user: secondListenerUser._id, role: 'listener', isActive: true },
      ]);

      await QueueItem.create([
        {
          _id: item1._id,
          room: activeRoom._id,
          track: trackB._id,
          addedBy: listenerUser._id,
          order: 0,
          status: 'queued',
        },
        {
          _id: item2._id,
          room: activeRoom._id,
          track: trackC._id,
          addedBy: secondListenerUser._id,
          order: 1,
          status: 'queued',
        },
      ]);
    });

    it('4. POST /api/v1/rooms/:roomId/queue/:itemId/vote - should upvote, toggle off, switch vote, and update Vote with unique index', async () => {
      // 1. Initial upvote (value: 1)
      const upRes = await request(app)
        .post(`/api/v1/rooms/${activeRoom._id}/queue/${item1._id}/vote`)
        .set('Authorization', `Bearer ${hostToken}`)
        .send({ value: 1 });

      expect(upRes.status).toBe(200);
      expect(upRes.body.data.hasVoted).toBe(true);
      expect(upRes.body.data.score).toBe(1);
      expect(upRes.body.data.upvotes).toBe(1);
      const dbUpvotedItem = await QueueItem.findById(item1._id);
      expect(dbUpvotedItem).toMatchObject({
        score: 1,
        upvotes: 1,
        downvotes: 0,
        voteCount: 1,
      });

      const invalidVote = await request(app)
        .post(`/api/v1/rooms/${activeRoom._id}/queue/${item1._id}/vote`)
        .set('Authorization', `Bearer ${hostToken}`)
        .send({ value: 0 });
      expect(invalidVote.status).toBe(400);

      // Verify Vote document exists with unique compound index
      const voteDoc = await Vote.findOne({
        room: activeRoom._id,
        user: hostUser._id,
        item: item1._id,
      });
      expect(voteDoc).not.toBeNull();
      expect(voteDoc.value).toBe(1);

      // 2. Toggle off: host votes 1 again -> removes vote
      const toggleRes = await request(app)
        .post(`/api/v1/rooms/${activeRoom._id}/queue/${item1._id}/vote`)
        .set('Authorization', `Bearer ${hostToken}`)
        .send({ value: 1 });

      expect(toggleRes.status).toBe(200);
      expect(toggleRes.body.data.hasVoted).toBe(false);
      expect(toggleRes.body.data.score).toBe(0);
      expect(toggleRes.body.data.upvotes).toBe(0);

      // Verify vote document removed
      const voteDocAfterToggle = await Vote.findOne({
        room: activeRoom._id,
        user: hostUser._id,
        item: item1._id,
      });
      expect(voteDocAfterToggle).toBeNull();

      // 3. New vote 1, then switch to -1 (downvote)
      await request(app)
        .post(`/api/v1/rooms/${activeRoom._id}/queue/${item1._id}/vote`)
        .set('Authorization', `Bearer ${hostToken}`)
        .send({ value: 1 });

      const switchRes = await request(app)
        .post(`/api/v1/rooms/${activeRoom._id}/queue/${item1._id}/vote`)
        .set('Authorization', `Bearer ${hostToken}`)
        .send({ value: -1 });

      expect(switchRes.status).toBe(200);
      expect(switchRes.body.data.hasVoted).toBe(true);
      expect(switchRes.body.data.userVote).toBe(-1);
      expect(switchRes.body.data.score).toBe(-1);
      expect(switchRes.body.data.downvotes).toBe(1);
      expect(switchRes.body.data.upvotes).toBe(0);
      const switchedItem = await QueueItem.findById(item1._id);
      expect(switchedItem).toMatchObject({
        score: -1,
        upvotes: 0,
        downvotes: 1,
        voteCount: 1,
      });
    });

    it('4. POST /api/v1/rooms/:roomId/queue/:itemId/vote - should auto-skip if downvotes exceed threshold % of listeners', async () => {
      // 3 participants in room. Threshold is 0.5 (i.e. Math.ceil(3 * 0.5) = 2 downvotes required)
      activeRoom.settings.downvoteSkipThreshold = 0.5;
      await activeRoom.save();

      // First downvote from host
      const res1 = await request(app)
        .post(`/api/v1/rooms/${activeRoom._id}/queue/${item1._id}/vote`)
        .set('Authorization', `Bearer ${hostToken}`)
        .send({ value: -1 });

      expect(res1.status).toBe(200);
      expect(res1.body.data.autoSkipped).toBeUndefined();

      // Second downvote from fan two -> triggers auto-skip
      const res2 = await request(app)
        .post(`/api/v1/rooms/${activeRoom._id}/queue/${item1._id}/vote`)
        .set('Authorization', `Bearer ${secondListenerToken}`)
        .send({ value: -1 });

      expect(res2.status).toBe(200);
      expect(res2.body.data.autoSkipped).toBe(true);
      // Item 1 should have been auto-removed from queue
      const updatedQueue = res2.body.data.queue;
      expect(updatedQueue.some((q) => q._id.toString() === item1._id.toString())).toBe(false);

      // Verify QueueItem marked as skipped in DB
      const dbItem = await QueueItem.findById(item1._id);
      expect(dbItem.status).toBe('skipped');
    });

    it('5. DELETE /api/v1/rooms/:roomId/queue/:itemId/vote - should remove user vote', async () => {
      // Host votes 1
      await request(app)
        .post(`/api/v1/rooms/${activeRoom._id}/queue/${item1._id}/vote`)
        .set('Authorization', `Bearer ${hostToken}`)
        .send({ value: 1 });

      // Host explicitly removes vote via DELETE
      const deleteVoteRes = await request(app)
        .delete(`/api/v1/rooms/${activeRoom._id}/queue/${item1._id}/vote`)
        .set('Authorization', `Bearer ${hostToken}`);

      expect(deleteVoteRes.status).toBe(200);
      expect(deleteVoteRes.body.success).toBe(true);
      expect(deleteVoteRes.body.data.score).toBe(0);
      expect(deleteVoteRes.body.data.upvotes).toBe(0);

      // Attempting to delete when not voted returns 404
      const failDelete = await request(app)
        .delete(`/api/v1/rooms/${activeRoom._id}/queue/${item1._id}/vote`)
        .set('Authorization', `Bearer ${hostToken}`);
      expect(failDelete.status).toBe(404);
    });

    it('3. DELETE /api/v1/rooms/:roomId/queue/:itemId - should allow adder or host/co-host to remove track, but forbid others', async () => {
      // item1 was added by listenerUser. secondListenerUser trying to delete should be 403
      const unauthorizedRes = await request(app)
        .delete(`/api/v1/rooms/${activeRoom._id}/queue/${item1._id}`)
        .set('Authorization', `Bearer ${secondListenerToken}`);

      expect(unauthorizedRes.status).toBe(403);

      // Adder (listenerUser) deleting their own item succeeds
      const adderDeleteRes = await request(app)
        .delete(`/api/v1/rooms/${activeRoom._id}/queue/${item1._id}`)
        .set('Authorization', `Bearer ${listenerToken}`);

      expect(adderDeleteRes.status).toBe(200);
      expect(adderDeleteRes.body.success).toBe(true);
      expect(
        adderDeleteRes.body.data.queue.some((q) => q._id.toString() === item1._id.toString())
      ).toBe(false);

      // Host deleting item2 succeeds
      const hostDeleteRes = await request(app)
        .delete(`/api/v1/rooms/${activeRoom._id}/queue/${item2._id}`)
        .set('Authorization', `Bearer ${hostToken}`);

      expect(hostDeleteRes.status).toBe(200);
      expect(hostDeleteRes.body.data.queue.length).toBe(0);
    });

    it('6. PUT /api/v1/rooms/:roomId/queue/reorder - should allow host override to reorder, pin, or skip', async () => {
      // Listener attempting reorder -> 403
      const listenerReorder = await request(app)
        .put(`/api/v1/rooms/${activeRoom._id}/queue/reorder`)
        .set('Authorization', `Bearer ${listenerToken}`)
        .send({ itemId: item2._id, newPosition: 0 });

      expect(listenerReorder.status).toBe(403);

      // Host moves item2 (index 1) to index 0
      const hostReorder = await request(app)
        .put(`/api/v1/rooms/${activeRoom._id}/queue/reorder`)
        .set('Authorization', `Bearer ${hostToken}`)
        .send({ itemId: item2._id, newPosition: 0 });

      expect(hostReorder.status).toBe(200);
      expect(hostReorder.body.data.queue[0]._id.toString()).toBe(item2._id.toString());

      const reorderedQueue = await request(app)
        .get(`/api/v1/rooms/${activeRoom._id}/queue`)
        .set('Authorization', `Bearer ${hostToken}`);
      expect(reorderedQueue.status).toBe(200);
      expect(reorderedQueue.body.data.queue[0]._id.toString()).toBe(item2._id.toString());

      // Host pins item1 -> item1 is pinned
      const hostPin = await request(app)
        .put(`/api/v1/rooms/${activeRoom._id}/queue/reorder`)
        .set('Authorization', `Bearer ${hostToken}`)
        .send({ itemId: item1._id, isPinned: true });

      expect(hostPin.status).toBe(200);
      const pinnedItem = hostPin.body.data.queue.find(
        (q) => q._id.toString() === item1._id.toString()
      );
      expect(pinnedItem.isPinned).toBe(true);

      // Host skips item2
      const hostSkip = await request(app)
        .put(`/api/v1/rooms/${activeRoom._id}/queue/reorder`)
        .set('Authorization', `Bearer ${hostToken}`)
        .send({ itemId: item2._id, skip: true });

      expect(hostSkip.status).toBe(200);
      expect(hostSkip.body.data.queue.some((q) => q._id.toString() === item2._id.toString())).toBe(
        false
      );
    });
  });

  describe('Real-Time Socket.io Collaborative Queue Events', () => {
    let socketHost;
    let socketListener;
    let syncRoom;

    beforeEach(async () => {
      syncRoom = await Room.create({
        title: 'Socket Queue Room',
        code: 'JAM-SQ01',
        host: hostUser._id,
        isPublic: true,
        participants: [
          { user: hostUser._id, role: 'host' },
          { user: listenerUser._id, role: 'listener' },
        ],
        playbackState: {
          currentTrack: trackA._id,
          isPlaying: true,
        },
        queue: [],
      });

      await RoomParticipant.create([
        { room: syncRoom._id, user: hostUser._id, role: 'host', isActive: true },
        { room: syncRoom._id, user: listenerUser._id, role: 'listener', isActive: true },
      ]);
    });

    afterEach(() => {
      if (socketHost && socketHost.connected) socketHost.disconnect();
      if (socketListener && socketListener.connected) socketListener.disconnect();
    });

    it('rejects queue commands from authenticated sockets that have not joined the room', (done) => {
      const socket = ioClient(`http://localhost:${serverPort}`, {
        auth: { token: listenerToken },
        transports: ['websocket'],
      });

      socket.on('connect', () => {
        socket.emit('queue:add', { roomId: syncRoom._id, trackId: trackB._id }, (response) => {
          expect(response.success).toBe(false);
          expect(response.statusCode).toBe(403);
          socket.disconnect();
          done();
        });
      });
    });

    it('should broadcast queue:item-added and queue:vote-updated over Socket.io', (done) => {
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

      const triggerFlow = () => {
        if (!hostJoined || !listenerJoined) return;

        // Listener adds track via socket command queue:add
        socketListener.emit(
          'queue:add',
          { roomId: syncRoom._id, trackId: trackB._id },
          (addRes) => {
            expect(addRes.success).toBe(true);
            const addedItem = addRes.queueItem;

            // Host votes on added item via socket command queue:vote
            socketHost.emit(
              'queue:vote',
              { roomId: syncRoom._id, itemId: addedItem._id, value: 1 },
              (voteRes) => {
                expect(voteRes.success).toBe(true);
                expect(voteRes.hasVoted).toBe(true);
                expect(voteRes.score).toBe(1);
              }
            );
          }
        );
      };

      let itemAddedReceived = false;

      socketListener.once('queue:item-added', (data) => {
        expect(data).toHaveProperty('item');
        expect(data.track.title).toBe('Starboy');
        itemAddedReceived = true;
      });

      socketListener.once('queue:vote-updated', (voteData) => {
        expect(itemAddedReceived).toBe(true);
        expect(voteData.score).toBe(1);
        expect(voteData.hasVoted).toBe(true);
        expect(voteData.userVote).toBe(1);
        done();
      });

      socketHost.on('connect', () => {
        socketHost.emit('room:join', { roomId: syncRoom._id }, () => {
          hostJoined = true;
          triggerFlow();
        });
      });

      socketListener.on('connect', () => {
        socketListener.emit('room:join', { roomId: syncRoom._id }, () => {
          listenerJoined = true;
          triggerFlow();
        });
      });
    });
  });
});
