const request = require('supertest');
const app = require('../src/app');
const Playlist = require('../src/models/Playlist');
const Track = require('../src/models/Track');
const Room = require('../src/models/Room');
const RoomParticipant = require('../src/models/RoomParticipant');
const QueueItem = require('../src/models/QueueItem');
const { setupTestDB, createTestUser } = require('./helpers');

setupTestDB();

describe('Phase 6 - Library and playlists', () => {
  let owner;
  let ownerToken;
  let editor;
  let editorToken;
  let listener;
  let listenerToken;
  let tracks;

  beforeEach(async () => {
    const ownerAuth = await createTestUser({ name: 'Playlist Owner', username: 'playlistowner' });
    owner = ownerAuth.user;
    ownerToken = ownerAuth.accessToken;
    const editorAuth = await createTestUser({
      name: 'Playlist Editor',
      username: 'playlisteditor',
    });
    editor = editorAuth.user;
    editorToken = editorAuth.accessToken;
    const listenerAuth = await createTestUser({
      name: 'Library Listener',
      username: 'librarylistener',
    });
    listener = listenerAuth.user;
    listenerToken = listenerAuth.accessToken;
    tracks = await Track.create([
      {
        title: 'Library Song One',
        artist: 'Library Artist',
        durationMs: 100000,
        uri: 'spotify:track:library1',
        addedBy: owner._id,
      },
      {
        title: 'Library Song Two',
        artist: 'Library Artist',
        durationMs: 120000,
        uri: 'spotify:track:library2',
        addedBy: owner._id,
      },
      {
        title: 'Library Song Three',
        artist: 'Library Artist',
        durationMs: 140000,
        uri: 'spotify:track:library3',
        addedBy: owner._id,
      },
    ]);
  });

  it('supports public playlist reads, owner metadata updates, library saving, and paginated library listing', async () => {
    const created = await request(app)
      .post('/api/v1/playlists')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: 'Library Collection',
        description: 'Songs for testing',
        isPublic: true,
        coverImage: 'https://example.test/cover.jpg',
      });
    expect(created.status).toBe(201);
    const playlistId = created.body.data.playlist._id;
    expect(created.body.data.playlist.coverUrl).toBe('https://example.test/cover.jpg');

    const publicRead = await request(app).get(`/api/v1/playlists/${playlistId}`);
    expect(publicRead.status).toBe(200);
    expect(publicRead.body.data.playlist.name).toBe('Library Collection');

    const saved = await request(app)
      .post(`/api/v1/playlists/${playlistId}/save`)
      .set('Authorization', `Bearer ${listenerToken}`);
    expect(saved.status).toBe(200);
    const listing = await request(app)
      .get('/api/v1/playlists?filter=library&page=1&limit=5&search=Collection')
      .set('Authorization', `Bearer ${listenerToken}`);
    expect(listing.status).toBe(200);
    expect(listing.body.data.playlists.map((item) => item._id)).toContain(playlistId);
    expect(listing.body.meta).toMatchObject({ page: 1, limit: 5, totalCount: 1 });

    const forbiddenUpdate = await request(app)
      .put(`/api/v1/playlists/${playlistId}`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({ name: 'Editor cannot rename' });
    expect(forbiddenUpdate.status).toBe(403);

    const ownerUpdate = await request(app)
      .put(`/api/v1/playlists/${playlistId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Updated Collection', isPublic: false });
    expect(ownerUpdate.status).toBe(200);
    expect(ownerUpdate.body.data.playlist.name).toBe('Updated Collection');

    const hiddenRead = await request(app).get(`/api/v1/playlists/${playlistId}`);
    expect(hiddenRead.status).toBe(403);
    const savedListAfterPrivacyChange = await request(app)
      .get('/api/v1/playlists?filter=saved')
      .set('Authorization', `Bearer ${listenerToken}`);
    expect(savedListAfterPrivacyChange.body.data.playlists).toHaveLength(0);

    const forbiddenDelete = await request(app)
      .delete(`/api/v1/playlists/${playlistId}`)
      .set('Authorization', `Bearer ${listenerToken}`);
    expect(forbiddenDelete.status).toBe(403);
    const deleted = await request(app)
      .delete(`/api/v1/playlists/${playlistId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(deleted.status).toBe(200);
  });

  it('supports editor track operations, exact reordering, removal, and duration recalculation', async () => {
    const playlist = await Playlist.create({
      name: 'Collaborative Library',
      owner: owner._id,
      isPublic: false,
      collaborators: [{ user: editor._id, role: 'editor' }],
      tracks: tracks.slice(0, 2).map((track, order) => ({
        track: track._id,
        addedBy: owner._id,
        order,
      })),
      totalDurationMs: 220000,
    });
    const added = await request(app)
      .patch(`/api/v1/playlists/${playlist._id}/tracks`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({ op: 'add', tracks: [tracks[2]._id] });
    expect(added.status).toBe(200);
    expect(added.body.data.playlist.tracks).toHaveLength(3);
    expect(added.body.data.playlist.totalDurationMs).toBe(360000);

    const itemIds = added.body.data.playlist.tracks.map((item) => item._id);
    const reordered = await request(app)
      .patch(`/api/v1/playlists/${playlist._id}/tracks`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({ op: 'reorder', from: 2, to: 0 });
    expect(reordered.status).toBe(200);
    expect(reordered.body.data.playlist.tracks[0]._id).toBe(itemIds[2]);

    const removed = await request(app)
      .patch(`/api/v1/playlists/${playlist._id}/tracks`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({ op: 'remove', tracks: [tracks[1]._id] });
    expect(removed.status).toBe(200);
    expect(removed.body.data.playlist.tracks).toHaveLength(2);
    expect(removed.body.data.playlist.totalDurationMs).toBe(240000);

    const viewerPlaylist = await Playlist.create({
      name: 'Viewer Library',
      owner: owner._id,
      collaborators: [{ user: listener._id, role: 'viewer' }],
    });
    const viewerDenied = await request(app)
      .patch(`/api/v1/playlists/${viewerPlaylist._id}/tracks`)
      .set('Authorization', `Bearer ${listenerToken}`)
      .send({ op: 'add', tracks: [tracks[0]._id] });
    expect(viewerDenied.status).toBe(403);
  });

  it('imports a saved playlist into an authorized room and saves played history as a playlist', async () => {
    const room = await Room.create({
      title: 'Library Import Room',
      code: `JAM-${Math.random().toString(16).slice(2, 8).toUpperCase()}`,
      host: owner._id,
      queueMode: 'open',
      settings: { allowGuestQueue: true, maxQueuePerUser: 10 },
      participants: [{ user: owner._id, role: 'host' }],
    });
    await RoomParticipant.create({
      room: room._id,
      user: owner._id,
      role: 'host',
      isActive: true,
    });
    const playlist = await Playlist.create({
      name: 'Room Setlist',
      owner: owner._id,
      isPublic: true,
      tracks: tracks.slice(0, 2).map((track, order) => ({
        track: track._id,
        addedBy: owner._id,
        order,
      })),
    });

    const imported = await request(app)
      .post(`/api/v1/rooms/${room._id}/queue/import-playlist`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ playlistId: playlist._id });
    expect(imported.status).toBe(201);
    expect(imported.body.data.addedCount).toBe(2);
    expect(await QueueItem.countDocuments({ room: room._id })).toBe(2);

    const roomWithHistory = await Room.findById(room._id);
    roomWithHistory.history = [
      { track: tracks[1]._id, playedAt: new Date('2026-01-01T00:03:00.000Z') },
      { track: tracks[0]._id, playedAt: new Date('2026-01-01T00:00:00.000Z') },
    ];
    await roomWithHistory.save();
    const savedHistory = await request(app)
      .post(`/api/v1/rooms/${room._id}/save-as-playlist`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Played in the Room', description: 'Playback history' });
    expect(savedHistory.status).toBe(201);
    expect(savedHistory.body.data.playlist.name).toBe('Played in the Room');
    expect(savedHistory.body.data.playlist.isPublic).toBe(false);
    expect(savedHistory.body.data.playlist.tracks.map((item) => item.track._id)).toEqual([
      tracks[0]._id.toString(),
      tracks[1]._id.toString(),
    ]);
  });
});
