const env = require('../../config/env');
const ApiError = require('../../utils/ApiError');
const MusicProvider = require('./MusicProvider');
const { fetchJson, toFormBody } = require('./providerUtils');

const SPOTIFY_API = 'https://api.spotify.com/v1';
const SPOTIFY_ACCOUNTS = 'https://accounts.spotify.com';

const normalizeSpotifyItem = (item, itemType = 'track') => {
  const album = item.album || (itemType === 'album' ? item : null);
  const artists = item.artists || [];
  const artist = artists
    .map((entry) => entry.name)
    .filter(Boolean)
    .join(', ');
  const isShow = itemType === 'show';
  return {
    provider: 'spotify',
    externalId: item.id,
    title: item.name,
    artist: isShow ? item.publisher || 'Podcast' : artist || 'Unknown artist',
    album: album?.name || (isShow ? item.name : ''),
    artwork: (album?.images || item.images || [])[0]?.url || null,
    durationMs: item.duration_ms || 0,
    previewUrl: item.preview_url || null,
    uri:
      item.uri ||
      `${isShow ? 'spotify:show' : itemType === 'album' ? 'spotify:album' : 'spotify:track'}:${item.id}`,
  };
};

class SpotifyProvider extends MusicProvider {
  constructor() {
    super();
    this.clientToken = null;
    this.clientTokenExpiresAt = 0;
    this.tokenRequest = null;
  }

  assertConfigured() {
    if (!env.SPOTIFY_CLIENT_ID || !env.SPOTIFY_CLIENT_SECRET) {
      throw new ApiError(
        503,
        'Spotify is not configured. Use the iTunes provider or configure Spotify credentials.'
      );
    }
  }

  async getClientToken() {
    this.assertConfigured();
    if (this.clientToken && Date.now() < this.clientTokenExpiresAt - 60000) {
      return this.clientToken;
    }
    if (this.tokenRequest) return this.tokenRequest;

    this.tokenRequest = (async () => {
      const credentials = Buffer.from(
        `${env.SPOTIFY_CLIENT_ID}:${env.SPOTIFY_CLIENT_SECRET}`
      ).toString('base64');
      const payload = await fetchJson(`${SPOTIFY_ACCOUNTS}/api/token`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${credentials}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: 'grant_type=client_credentials',
      });
      if (!payload.access_token || !Number.isFinite(Number(payload.expires_in))) {
        throw new ApiError(502, 'Spotify did not return a valid client access token.');
      }
      this.clientToken = payload.access_token;
      this.clientTokenExpiresAt = Date.now() + payload.expires_in * 1000;
      return this.clientToken;
    })();

    try {
      return await this.tokenRequest;
    } finally {
      this.tokenRequest = null;
    }
  }

  async apiRequest(path) {
    const token = await this.getClientToken();
    return fetchJson(`${SPOTIFY_API}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
  }

  async search({ q, type = 'track', limit = 20, offset = 0 }) {
    const spotifyType = type === 'podcast' ? 'show' : type;
    const params = new URLSearchParams({
      q,
      type: spotifyType,
      limit: String(limit),
      offset: String(offset),
    });
    const payload = await this.apiRequest(`/search?${params}`);
    const collection = payload[`${spotifyType}s`];
    return (collection?.items || []).map((item) => normalizeSpotifyItem(item, spotifyType));
  }

  async getTrack(externalId) {
    const item = await this.apiRequest(`/tracks/${encodeURIComponent(externalId)}`);
    return normalizeSpotifyItem(item);
  }

  getAuthUrl(state) {
    this.assertConfigured();
    const params = new URLSearchParams({
      client_id: env.SPOTIFY_CLIENT_ID,
      response_type: 'code',
      redirect_uri: env.SPOTIFY_REDIRECT_URI,
      scope: 'user-read-private user-read-email',
      state,
    });
    return `${SPOTIFY_ACCOUNTS}/authorize?${params}`;
  }

  async requestUserToken(fields) {
    this.assertConfigured();
    const credentials = Buffer.from(
      `${env.SPOTIFY_CLIENT_ID}:${env.SPOTIFY_CLIENT_SECRET}`
    ).toString('base64');
    return fetchJson(`${SPOTIFY_ACCOUNTS}/api/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${credentials}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: toFormBody(fields),
    });
  }

  async exchangeCode(code) {
    return this.requestUserToken({
      grant_type: 'authorization_code',
      code,
      redirect_uri: env.SPOTIFY_REDIRECT_URI,
    });
  }

  async refreshToken(refreshToken) {
    return this.requestUserToken({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    });
  }

  async getCurrentUser(accessToken) {
    return fetchJson(`${SPOTIFY_API}/me`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
  }
}

module.exports = { SpotifyProvider, normalizeSpotifyItem };
