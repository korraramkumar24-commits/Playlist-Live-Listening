const request = require('supertest');
const app = require('../src/app');
const { setupTestDB, createTestUser } = require('./helpers');
const Track = require('../src/models/Track');

setupTestDB();

describe('Track & Playlist Endpoints (/api/v1/tracks & /api/v1/playlists)', () => {
  let userToken;
  let userId;

  beforeEach(async () => {
    const authData = await createTestUser();
    userToken = authData.accessToken;
    userId = authData.user._id;
  });

  describe('Track Management', () => {
    it('should create a new track in catalog', async () => {
      const res = await request(app)
        .post('/api/v1/tracks')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          title: 'Starboy',
          artist: 'The Weeknd',
          album: 'Starboy',
          durationMs: 230453,
          uri: 'spotify:track:7MXVkk9YM5IZxh0wAE23mn',
          genre: 'R&B / Electronic',
          bpm: 93,
          energy: 0.8,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.track.title).toBe('Starboy');
    });

    it('should search tracks with pagination and genre filtering', async () => {
      await Track.create([
        {
          title: 'Midnight City',
          artist: 'M83',
          durationMs: 243266,
          uri: 'spotify:track:1',
          genre: 'Electronic',
          addedBy: userId,
        },
        {
          title: 'Levitating',
          artist: 'Dua Lipa',
          durationMs: 203807,
          uri: 'spotify:track:2',
          genre: 'Pop',
          addedBy: userId,
        },
      ]);

      const res = await request(app)
        .get('/api/v1/tracks?genre=Electronic&page=1&limit=10');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.tracks.length).toBe(1);
      expect(res.body.data.tracks[0].title).toBe('Midnight City');
      expect(res.body.data.tracks[0].addedBy).not.toHaveProperty('email');
      expect(res.body.meta.totalCount).toBe(1);
    });

    it('should seed default listening catalog tracks', async () => {
      const res = await request(app)
        .post('/api/v1/tracks/seed')
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.count).toBeGreaterThan(0);
    });
  });

  describe('Playlist Management & Collaborative Editing', () => {
    it('should create a playlist and add tracks with duration recalculation', async () => {
      // 1. Create Track
      const track = await Track.create({
        title: 'As It Was',
        artist: 'Harry Styles',
        durationMs: 167303,
        uri: 'spotify:track:asitwas',
        addedBy: userId,
      });

      // 2. Create Playlist
      const createRes = await request(app)
        .post('/api/v1/playlists')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          name: 'Summer Vibes 2026',
          description: 'Top summer party anthems',
          isPublic: true,
        });

      expect(createRes.status).toBe(201);
      const playlistId = createRes.body.data.playlist._id;

      // 3. Add track to playlist
      const addRes = await request(app)
        .post(`/api/v1/playlists/${playlistId}/tracks`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          trackId: track._id.toString(),
          notes: 'Great opening song',
        });

      expect(addRes.status).toBe(200);
      expect(addRes.body.data.playlist.tracks.length).toBe(1);
      expect(addRes.body.data.playlist.totalDurationMs).toBe(167303);
    });

    it('should generate an AI Smart Playlist using Gemini', async () => {
      const res = await request(app)
        .post('/api/v1/playlists/generate-ai')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          prompt: 'Late night Tokyo synthwave cruise',
          mood: 'neon-chill',
          genre: 'Synthwave',
          count: 4,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.playlist.isAiGenerated).toBe(true);
      expect(res.body.data.playlist.tracks.length).toBe(4);
      expect(res.body.data.playlist.totalDurationMs).toBeGreaterThan(0);
    });
  });
});
