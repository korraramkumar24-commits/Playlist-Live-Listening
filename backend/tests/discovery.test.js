const request = require('supertest');
const app = require('../src/app');
const Room = require('../src/models/Room');
const RoomParticipant = require('../src/models/RoomParticipant');
const ChatMessage = require('../src/models/ChatMessage');
const ListenSession = require('../src/models/ListenSession');
const Tip = require('../src/models/Tip');
const User = require('../src/models/User');
const { setupTestDB, createTestUser } = require('./helpers');
const discoveryService = require('../src/services/discoveryService');

setupTestDB();

describe('Phase 7 - Discovery', () => {
  let host;
  let hostToken;
  let listener;
  let listenerToken;
  let hostTwo;
  let room;
  let newerRoom;

  const makeRoom = (overrides = {}) =>
    Room.create({
      title: 'Ambient Sessions',
      code: `JAM-${Math.random().toString(16).slice(2, 8).toUpperCase()}`,
      host: host._id,
      hostUsername: host.username,
      genres: ['Electronic'],
      tags: ['Chill'],
      language: 'en',
      type: 'music',
      isPublic: true,
      isPrivate: false,
      ...overrides,
    });

  beforeEach(async () => {
    const hostAuth = await createTestUser({ name: 'Ambient Host', username: 'ambient_host' });
    host = hostAuth.user;
    hostToken = hostAuth.accessToken;
    const listenerAuth = await createTestUser({
      name: 'Discovery Listener',
      username: 'discovery_listener',
    });
    listener = listenerAuth.user;
    listenerToken = listenerAuth.accessToken;
    hostTwo = (await createTestUser({ name: 'Jazz Host', username: 'jazz_host' })).user;

    room = await makeRoom();
    newerRoom = await makeRoom({
      title: 'Late Night Jazz',
      host: hostTwo._id,
      hostUsername: hostTwo.username,
      genres: ['Jazz'],
      tags: ['Night'],
      type: 'podcast',
      language: 'fr',
    });
    await RoomParticipant.create([
      { room: room._id, user: host._id, role: 'host', isActive: true },
      { room: room._id, user: listener._id, role: 'listener', isActive: true },
      { room: newerRoom._id, user: hostTwo._id, role: 'host', isActive: true },
    ]);
  });

  afterEach(() => {
    discoveryService.clearTrendingCache();
  });

  it('filters and paginates public rooms using live listener counts', async () => {
    const response = await request(app).get(
      '/api/v1/discover/rooms?genre=Electronic&type=music&minListeners=2&sort=listeners&page=1&limit=10'
    );
    expect(response.status).toBe(200);
    expect(response.body.data.rooms).toHaveLength(1);
    expect(response.body.data.rooms[0]).toMatchObject({
      title: 'Ambient Sessions',
      participantCount: 2,
      language: 'en',
    });
    expect(response.body.meta.totalCount).toBe(1);

    const newest = await request(app).get('/api/v1/discover/rooms?sort=newest&limit=1&page=1');
    const nextPage = await request(app).get('/api/v1/discover/rooms?sort=newest&limit=1&page=2');
    expect(newest.body.data.rooms[0]._id).toBe(newerRoom._id.toString());
    expect(nextPage.body.data.rooms[0]._id).toBe(room._id.toString());
    expect(newest.body.meta.totalPages).toBe(2);

    const hiddenRoom = await makeRoom({
      title: 'Private Hideout',
      isPublic: false,
      isPrivate: true,
      host: hostTwo._id,
      hostUsername: hostTwo.username,
    });
    const publicRooms = await request(app).get('/api/v1/discover/rooms');
    expect(publicRooms.body.data.rooms.map((item) => item._id)).not.toContain(
      hiddenRoom._id.toString()
    );
  });

  it('searches indexed room metadata and host username and returns live genre counts', async () => {
    const titleSearch = await request(app).get('/api/v1/discover/search?q=Ambient%20Sessions');
    expect(titleSearch.status).toBe(200);
    expect(titleSearch.body.data.rooms.map((item) => item._id)).toContain(room._id.toString());

    const hostSearch = await request(app).get('/api/v1/discover/search?q=jazz_host');
    expect(hostSearch.status).toBe(200);
    expect(hostSearch.body.data.rooms.map((item) => item._id)).toContain(newerRoom._id.toString());

    const genres = await request(app).get('/api/v1/discover/genres');
    expect(genres.status).toBe(200);
    expect(genres.body.data.genres).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ genre: 'electronic', liveRoomCount: 1 }),
        expect.objectContaining({ genre: 'chill', liveRoomCount: 1 }),
      ])
    );
  });

  it('scores trending rooms from listeners, chat velocity, tips, and recency', async () => {
    await ChatMessage.create([
      { room: room._id, user: listener._id, type: 'user', content: 'Great mix!' },
      { room: room._id, user: listener._id, type: 'user', content: 'Love it!' },
    ]);
    await Tip.create({
      room: room._id,
      sender: listener._id,
      recipient: host._id,
      amount: 500,
      status: 'succeeded',
    });

    const response = await request(app).get('/api/v1/discover/trending');
    expect(response.status).toBe(200);
    expect(response.body.data.rooms[0]).toMatchObject({
      _id: room._id.toString(),
      participantCount: 2,
      chatVelocity: 2,
      tipAmountCents: 500,
      tipCount: 1,
    });
    expect(response.body.data.rooms[0].trendingScore).toBeGreaterThan(0);

    await ChatMessage.create({
      room: room._id,
      user: listener._id,
      type: 'user',
      content: 'This arrives after the first calculation.',
    });
    const cached = await request(app).get('/api/v1/discover/trending');
    expect(cached.body.data.rooms[0].chatVelocity).toBe(2);
  });

  it('recommends rooms by favorite/listened genres and joins a private room by invite code', async () => {
    await User.updateOne(
      { _id: listener._id },
      { $set: { 'preferences.favoriteGenres': ['Jazz'] } }
    );
    await ListenSession.create({ user: listener._id, room: newerRoom._id });
    const recommended = await request(app)
      .get('/api/v1/discover/recommended')
      .set('Authorization', `Bearer ${listenerToken}`);
    expect(recommended.status).toBe(200);
    expect(recommended.body.data.basedOnGenres).toContain('Jazz');
    expect(recommended.body.data.rooms[0]._id).toBe(newerRoom._id.toString());

    const privateRoom = await makeRoom({
      title: 'Invite Only',
      isPublic: false,
      isPrivate: true,
      host: host._id,
      hostUsername: host.username,
    });
    const joined = await request(app)
      .post('/api/v1/discover/join-by-code')
      .set('Authorization', `Bearer ${listenerToken}`)
      .send({ inviteCode: privateRoom.inviteCode });
    expect(joined.status).toBe(200);
    expect(joined.body.data.room._id).toBe(privateRoom._id.toString());

    const badCode = await request(app)
      .post('/api/v1/discover/join-by-code')
      .set('Authorization', `Bearer ${listenerToken}`)
      .send({ inviteCode: 'JAM-NOTFOUND' });
    expect(badCode.status).toBe(404);
  });
});
