const request = require('supertest');
const app = require('../src/app');
const Track = require('../src/models/Track');
const MusicConnection = require('../src/models/MusicConnection');
const musicService = require('../src/services/musicService');
const trackService = require('../src/services/trackService');
const { setupTestDB, createTestUser } = require('./helpers');

setupTestDB();

const providerResponse = (payload, status = 200, retryAfter = null) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: { get: (name) => (name === 'retry-after' ? retryAfter : null) },
  text: async () => JSON.stringify(payload),
});

describe('Phase 5 - Music providers', () => {
  let user;
  let accessToken;

  beforeEach(async () => {
    musicService.clearSearchCache();
    const auth = await createTestUser({ name: 'Music User', username: 'musicuser' });
    user = auth.user;
    accessToken = auth.accessToken;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('searches through the unauthenticated iTunes fallback and caches normalized results', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(
      providerResponse({
        resultCount: 1,
        results: [
          {
            trackId: 12345,
            trackName: 'Fallback Song',
            artistName: 'Fallback Artist',
            collectionName: 'Fallback Album',
            artworkUrl100: 'https://example.test/100x100bb.jpg',
            trackTimeMillis: 180000,
            previewUrl: 'https://example.test/preview.mp3',
            trackViewUrl: 'https://music.example.test/track/12345',
          },
        ],
      })
    );

    const first = await request(app).get('/api/v1/music/search?q=fallback');
    const cached = await request(app).get('/api/v1/music/search?q=fallback');

    expect(first.status).toBe(200);
    expect(first.body.data.provider).toBe('itunes');
    expect(first.body.meta).toEqual({ limit: 20, offset: 0, count: 1 });
    expect(first.body.data.results[0]).toEqual({
      provider: 'itunes',
      externalId: '12345',
      title: 'Fallback Song',
      artist: 'Fallback Artist',
      album: 'Fallback Album',
      artwork: 'https://example.test/600x600bb.jpg',
      durationMs: 180000,
      previewUrl: 'https://example.test/preview.mp3',
      uri: 'https://music.example.test/track/12345',
    });
    expect(cached.body.data.results).toEqual(first.body.data.results);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('caches Spotify track metadata in Track with an expiry and maps provider rate limits', async () => {
    const fetchMock = jest.spyOn(global, 'fetch');
    fetchMock
      .mockResolvedValueOnce(
        providerResponse({ access_token: 'client-token', token_type: 'Bearer', expires_in: 3600 })
      )
      .mockResolvedValueOnce(
        providerResponse({
          id: 'spotify-track-id',
          name: 'Cached Song',
          artists: [{ name: 'Cached Artist' }],
          album: {
            name: 'Cached Album',
            images: [{ url: 'https://example.test/art.jpg' }],
          },
          duration_ms: 210000,
          preview_url: null,
          uri: 'spotify:track:spotify-track-id',
        })
      );

    const first = await request(app).get('/api/v1/music/tracks/spotify/spotify-track-id');
    const cached = await request(app).get('/api/v1/music/tracks/spotify/spotify-track-id');
    const stored = await Track.findOne({ provider: 'spotify', externalId: 'spotify-track-id' });

    expect(first.status).toBe(200);
    expect(first.body.data.track.title).toBe('Cached Song');
    expect(first.body.data.track._id).toBe(stored._id.toString());
    expect(cached.body.data.track).toEqual(first.body.data.track);
    expect(stored.cacheExpiresAt.getTime()).toBeGreaterThan(Date.now());
    expect(fetchMock).toHaveBeenCalledTimes(2);

    fetchMock.mockResolvedValueOnce(
      providerResponse({ error: { message: 'Too many requests' } }, 429, '7')
    );
    const limited = await request(app).get('/api/v1/music/search?q=limit&provider=spotify');
    expect(limited.status).toBe(429);
    expect(limited.headers['retry-after']).toBe('7');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('retains cached metadata when a track becomes a playlist or room reference', async () => {
    const track = await Track.create({
      provider: 'itunes',
      externalId: '87654',
      title: 'Referenced Song',
      artist: 'Referenced Artist',
      durationMs: 125000,
      uri: 'https://music.example.test/track/87654',
      cacheExpiresAt: new Date(Date.now() + 60000),
    });

    await trackService.retainTrack(track);
    const retained = await Track.findById(track._id).lean();
    expect(retained.cacheExpiresAt).toBeUndefined();
  });

  it('completes Spotify OAuth from signed state, encrypts and refreshes tokens, and disconnects', async () => {
    const connect = await request(app)
      .get('/api/v1/music/connect/spotify')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(connect.status).toBe(200);
    const authorizationUrl = new URL(connect.body.data.url);
    expect(authorizationUrl.origin).toBe('https://accounts.spotify.com');
    const state = authorizationUrl.searchParams.get('state');
    expect(state).toBeTruthy();

    const fetchMock = jest.spyOn(global, 'fetch');
    fetchMock
      .mockResolvedValueOnce(
        providerResponse({
          access_token: 'user-access-token',
          refresh_token: 'user-refresh-token',
          expires_in: 3600,
          scope: 'user-read-private user-read-email',
        })
      )
      .mockResolvedValueOnce(
        providerResponse({
          id: 'spotify-user',
          product: 'premium',
          external_urls: { spotify: 'https://open.spotify.com/user/spotify-user' },
        })
      );

    const callback = await request(app).get(
      `/api/v1/music/callback/spotify?code=auth-code&state=${encodeURIComponent(state)}`
    );
    expect(callback.status).toBe(200);
    expect(callback.body.data.connection.providerUserId).toBe('spotify-user');
    expect(callback.body.data.connection).not.toHaveProperty('accessToken');

    let connection = await MusicConnection.findOne({ user: user._id, provider: 'spotify' }).select(
      '+encryptedAccessToken +encryptedRefreshToken +iv +refreshIv +accessAuthTag +refreshAuthTag'
    );
    expect(connection.getDecryptedTokens()).toEqual({
      accessToken: 'user-access-token',
      refreshToken: 'user-refresh-token',
    });
    const connections = await request(app)
      .get('/api/v1/music/connections')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(connections.status).toBe(200);
    expect(connections.body.data.connections).toEqual([
      expect.objectContaining({
        provider: 'spotify',
        providerUserId: 'spotify-user',
        isConnected: true,
      }),
    ]);

    connection.expiresAt = new Date(Date.now() - 1000);
    await connection.save();
    fetchMock.mockResolvedValueOnce(
      providerResponse({ access_token: 'rotated-access-token', expires_in: 3600 })
    );

    const [refreshedToken, concurrentToken] = await Promise.all([
      musicService.getUserAccessToken(user._id, 'spotify'),
      musicService.getUserAccessToken(user._id, 'spotify'),
    ]);
    connection = await MusicConnection.findOne({ user: user._id, provider: 'spotify' }).select(
      '+encryptedAccessToken +encryptedRefreshToken +iv +refreshIv +accessAuthTag +refreshAuthTag'
    );
    expect(refreshedToken).toBe('rotated-access-token');
    expect(concurrentToken).toBe('rotated-access-token');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(connection.getDecryptedTokens()).toEqual({
      accessToken: 'rotated-access-token',
      refreshToken: 'user-refresh-token',
    });

    const replay = await request(app).get(
      `/api/v1/music/callback/spotify?code=auth-code&state=${encodeURIComponent(state)}`
    );
    expect(replay.status).toBe(400);

    const disconnected = await request(app)
      .delete('/api/v1/music/connect/spotify')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(disconnected.status).toBe(200);
    expect(disconnected.body.data.disconnected).toBe(true);
    expect(await MusicConnection.countDocuments({ user: user._id })).toBe(0);
  });
});
