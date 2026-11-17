const request = require('supertest');
const http = require('http');
const ioClient = require('socket.io-client');
const app = require('../src/app');
const { initSocket } = require('../src/config/socket');
const registerSockets = require('../src/sockets');
const Room = require('../src/models/Room');
const RoomParticipant = require('../src/models/RoomParticipant');
const ChatMessage = require('../src/models/ChatMessage');
const Ban = require('../src/models/Ban');
const { setupTestDB, createTestUser } = require('./helpers');
const syncEngine = require('../src/services/syncEngine');

setupTestDB();

describe('Phase 4 - Live room chat', () => {
  let host;
  let hostToken;
  let listener;
  let listenerToken;
  let outsider;
  let outsiderToken;
  let room;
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
    ioServer?.close();
    server.close(done);
  });

  beforeEach(async () => {
    const hostAuth = await createTestUser({ name: 'Chat Host', username: 'chathost' });
    host = hostAuth.user;
    hostToken = hostAuth.accessToken;
    const listenerAuth = await createTestUser({ name: 'Chat Listener', username: 'chatlistener' });
    listener = listenerAuth.user;
    listenerToken = listenerAuth.accessToken;
    const outsiderAuth = await createTestUser({ name: 'Chat Outsider', username: 'chatoutsider' });
    outsider = outsiderAuth.user;
    outsiderToken = outsiderAuth.accessToken;

    room = await Room.create({
      title: 'Chat Room',
      code: `JAM-${Math.random().toString(16).slice(2, 8).toUpperCase()}`,
      host: host._id,
      chatEnabled: true,
      settings: { chatEnabled: true },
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

  afterEach(() => {
    syncEngine.stopSyncEngine();
  });

  it('persists sanitized messages, replies, and cursor-paginates only for participants', async () => {
    const first = await request(app)
      .post(`/api/v1/rooms/${room._id}/messages`)
      .set('Authorization', `Bearer ${listenerToken}`)
      .send({ text: '<script>alert(1)</script><b>Hello</b>' });
    expect(first.status).toBe(201);
    expect(first.body.data.message.content).toBe('Hello');
    expect(await ChatMessage.countDocuments({ room: room._id })).toBe(1);

    const second = await request(app)
      .post(`/api/v1/rooms/${room._id}/messages`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({ text: 'Reply here', replyTo: first.body.data.message._id });
    expect(second.status).toBe(201);
    expect(second.body.data.message.replyTo._id).toBe(first.body.data.message._id);

    const page = await request(app)
      .get(`/api/v1/rooms/${room._id}/messages?limit=1`)
      .set('Authorization', `Bearer ${listenerToken}`);
    expect(page.status).toBe(200);
    expect(page.body.data.messages).toHaveLength(1);
    expect(page.body.data.messages[0].content).toBe('Reply here');
    expect(page.body.data.hasMore).toBe(true);

    const olderPage = await request(app)
      .get(`/api/v1/rooms/${room._id}/messages?before=${page.body.data.nextCursor}`)
      .set('Authorization', `Bearer ${listenerToken}`);
    expect(olderPage.status).toBe(200);
    expect(olderPage.body.data.messages[0].content).toBe('Hello');

    const denied = await request(app)
      .get(`/api/v1/rooms/${room._id}/messages`)
      .set('Authorization', `Bearer ${outsiderToken}`);
    expect(denied.status).toBe(403);
  });

  it('rejects invalid cursor IDs and enforces message rate limits per user', async () => {
    const invalidRoomId = await request(app)
      .get('/api/v1/rooms/not-a-room/messages')
      .set('Authorization', `Bearer ${hostToken}`);
    expect(invalidRoomId.status).toBe(400);

    const invalidCursor = await request(app)
      .get(`/api/v1/rooms/${room._id}/messages?before=bad`)
      .set('Authorization', `Bearer ${hostToken}`);
    expect(invalidCursor.status).toBe(400);

    let lastResponse;
    for (let index = 0; index < 6; index += 1) {
      lastResponse = await request(app)
        .post(`/api/v1/rooms/${room._id}/messages`)
        .set('Authorization', `Bearer ${listenerToken}`)
        .send({ text: `message ${index}` });
    }
    expect(lastResponse.status).toBe(429);
  });

  it('enforces room chat settings, mute status, and room bans', async () => {
    room.chatEnabled = false;
    room.settings.chatEnabled = false;
    await room.save();
    const disabled = await request(app)
      .post(`/api/v1/rooms/${room._id}/messages`)
      .set('Authorization', `Bearer ${listenerToken}`)
      .send({ text: 'not accepted' });
    expect(disabled.status).toBe(403);

    room.chatEnabled = true;
    room.settings.chatEnabled = true;
    await room.save();
    await RoomParticipant.updateOne({ room: room._id, user: listener._id }, { isMuted: true });
    const muted = await request(app)
      .post(`/api/v1/rooms/${room._id}/messages`)
      .set('Authorization', `Bearer ${listenerToken}`)
      .send({ text: 'not accepted' });
    expect(muted.status).toBe(403);

    await RoomParticipant.updateOne({ room: room._id, user: listener._id }, { isMuted: false });
    await Ban.create({
      room: room._id,
      user: listener._id,
      bannedBy: host._id,
      scope: 'room',
      reason: 'Test room ban',
      isActive: true,
    });
    const banned = await request(app)
      .post(`/api/v1/rooms/${room._id}/messages`)
      .set('Authorization', `Bearer ${listenerToken}`)
      .send({ text: 'not accepted' });
    expect(banned.status).toBe(403);
  });

  it('soft-deletes messages for author/host, toggles reactions, and restricts pinning', async () => {
    const sent = await request(app)
      .post(`/api/v1/rooms/${room._id}/messages`)
      .set('Authorization', `Bearer ${listenerToken}`)
      .send({ text: 'Message to moderate' });
    const messageId = sent.body.data.message._id;

    const reaction = await request(app)
      .post(`/api/v1/rooms/${room._id}/messages/${messageId}/react`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({ emoji: '🎧' });
    expect(reaction.status).toBe(200);
    expect(reaction.body.data.hasReacted).toBe(true);
    const toggle = await request(app)
      .post(`/api/v1/rooms/${room._id}/messages/${messageId}/react`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({ emoji: '🎧' });
    expect(toggle.body.data.hasReacted).toBe(false);

    const forbiddenPin = await request(app)
      .put(`/api/v1/rooms/${room._id}/messages/${messageId}/pin`)
      .set('Authorization', `Bearer ${listenerToken}`)
      .send({ isPinned: true });
    expect(forbiddenPin.status).toBe(403);

    await RoomParticipant.updateOne({ room: room._id, user: listener._id }, { role: 'co-host' });
    const pin = await request(app)
      .put(`/api/v1/rooms/${room._id}/messages/${messageId}/pin`)
      .set('Authorization', `Bearer ${listenerToken}`)
      .send({ isPinned: true });
    expect(pin.status).toBe(200);
    expect(pin.body.data.isPinned).toBe(true);

    const forbiddenDelete = await request(app)
      .delete(`/api/v1/rooms/${room._id}/messages/${messageId}`)
      .set('Authorization', `Bearer ${outsiderToken}`);
    expect(forbiddenDelete.status).toBe(403);

    const deleted = await request(app)
      .delete(`/api/v1/rooms/${room._id}/messages/${messageId}`)
      .set('Authorization', `Bearer ${listenerToken}`);
    expect(deleted.status).toBe(200);
    const stored = await ChatMessage.findById(messageId);
    expect(stored.isDeleted).toBe(true);

    const history = await request(app)
      .get(`/api/v1/rooms/${room._id}/messages`)
      .set('Authorization', `Bearer ${hostToken}`);
    expect(history.body.data.messages[0].content).toBe('[This message was deleted]');
  });

  it('uses service chat persistence and typing broadcasts for joined socket members', (done) => {
    const socketHost = ioClient(`http://localhost:${serverPort}`, {
      auth: { token: hostToken },
      transports: ['websocket'],
    });
    const socketListener = ioClient(`http://localhost:${serverPort}`, {
      auth: { token: listenerToken },
      transports: ['websocket'],
    });
    const socketOutsider = ioClient(`http://localhost:${serverPort}`, {
      auth: { token: outsiderToken },
      transports: ['websocket'],
    });
    let joined = 0;
    const finish = (error) => {
      socketHost.disconnect();
      socketListener.disconnect();
      socketOutsider.disconnect();
      if (error) done(error);
      else done();
    };
    const onJoin = () => {
      joined += 1;
      if (joined !== 2) return;
      socketListener.once('chat:message', (message) => {
        expect(message.content).toBe('Socket message');
        socketListener.once('chat:typing', (typing) => {
          expect(typing.isTyping).toBe(true);
          finish();
        });
        socketHost.emit('chat:typing', { roomId: room._id, isTyping: true });
      });
      socketListener.emit('chat:send', { roomId: room._id, text: 'Socket message' }, (result) =>
        expect(result.success).toBe(true)
      );
    };
    socketHost.on('connect', () => {
      socketHost.emit('room:join', { roomId: room._id }, onJoin);
    });
    socketListener.on('connect', () => {
      socketListener.emit('room:join', { roomId: room._id }, onJoin);
    });
    socketOutsider.on('connect', () => {
      socketOutsider.emit('chat:send', { roomId: room._id, text: 'forbidden' }, (response) => {
        expect(response.success).toBe(false);
        expect(response.statusCode).toBe(403);
      });
    });
    socketHost.on('connect_error', finish);
    socketListener.on('connect_error', finish);
    socketOutsider.on('connect_error', finish);
  });

  it('broadcasts AI DJ commentary on the event consumed by the chat UI', (done) => {
    const socketHost = ioClient(`http://localhost:${serverPort}`, {
      auth: { token: hostToken },
      transports: ['websocket'],
    });
    const socketListener = ioClient(`http://localhost:${serverPort}`, {
      auth: { token: listenerToken },
      transports: ['websocket'],
    });
    let joined = 0;
    const finish = (error) => {
      socketHost.disconnect();
      socketListener.disconnect();
      if (error) done(error);
      else done();
    };
    const onJoin = (response) => {
      if (!response?.success) {
        finish(new Error(response?.message || 'Could not join the room.'));
        return;
      }
      joined += 1;
      if (joined !== 2) return;

      socketListener.once('chat:message', (message) => {
        expect(message.type).toBe('dj');
        expect(message.content).toContain('Up next');
        finish();
      });
      socketHost.emit('dj:trigger_commentary', { roomId: room._id }, (response) => {
        expect(response.success).toBe(true);
      });
    };
    socketHost.on('connect', () => socketHost.emit('room:join', { roomId: room._id }, onJoin));
    socketListener.on('connect', () =>
      socketListener.emit('room:join', { roomId: room._id }, onJoin)
    );
    socketHost.on('connect_error', finish);
    socketListener.on('connect_error', finish);
  });
});
