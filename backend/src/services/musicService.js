const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const Track = require('../models/Track');
const MusicConnection = require('../models/MusicConnection');
const ApiError = require('../utils/ApiError');
const { SpotifyProvider } = require('./music/SpotifyProvider');
const { ITunesProvider } = require('./music/ITunesProvider');

const providers = {
  spotify: new SpotifyProvider(),
  itunes: new ITunesProvider(),
};
const searchCache = new Map();
const consumedOAuthStates = new Map();
const tokenRefreshRequests = new Map();
const SEARCH_CACHE_TTL_MS = 60 * 1000;
const MAX_SEARCH_CACHE_ENTRIES = 500;
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const TRACK_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

const getProvider = (name = env.MUSIC_DEFAULT_PROVIDER) => {
  const provider = providers[name];
  if (!provider) throw ApiError.badRequest(`Unsupported music provider "${name}".`);
  return provider;
};

const getSearchResults = async ({ q, type = 'track', provider, limit = 20, offset = 0 }) => {
  const providerName = provider || env.MUSIC_DEFAULT_PROVIDER;
  const cacheKey = JSON.stringify([providerName, q.trim(), type, limit, offset]);
  const cached = searchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      provider: providerName,
      results: cached.results,
      limit,
      offset,
    };
  }
  if (cached) searchCache.delete(cacheKey);

  const results = await getProvider(providerName).search({ q: q.trim(), type, limit, offset });
  if (searchCache.size >= MAX_SEARCH_CACHE_ENTRIES) {
    const oldestKey = searchCache.keys().next().value;
    if (oldestKey) searchCache.delete(oldestKey);
  }
  searchCache.set(cacheKey, { results, expiresAt: Date.now() + SEARCH_CACHE_TTL_MS });
  return { provider: providerName, results, limit, offset };
};

const toTrackDto = (track) => ({
  _id: track._id,
  provider: track.provider,
  externalId: track.externalId,
  title: track.title,
  artist: track.artist,
  album: track.album || '',
  artwork: track.coverUrl || null,
  durationMs: track.durationMs || 0,
  previewUrl: track.previewUrl || null,
  uri: track.uri,
});

const getTrack = async (providerName, externalId) => {
  const provider = getProvider(providerName);
  const now = new Date();
  const cached = await Track.findOne({
    provider: providerName,
    externalId,
    cacheExpiresAt: { $gt: now },
  }).lean();
  if (cached) return toTrackDto(cached);

  const dto = await provider.getTrack(externalId);
  if (dto.provider !== providerName || String(dto.externalId) !== externalId) {
    throw new ApiError(502, 'Music provider returned metadata for a different track.');
  }
  let cachedTrack;
  if (dto.durationMs >= 1000 && dto.title && dto.artist && dto.uri) {
    cachedTrack = await Track.findOneAndUpdate(
      { provider: providerName, externalId },
      {
        $set: {
          title: dto.title,
          artist: dto.artist,
          album: dto.album || 'Single',
          durationMs: dto.durationMs,
          uri: dto.uri,
          provider: providerName,
          externalId: dto.externalId,
          coverUrl: dto.artwork || '',
          previewUrl: dto.previewUrl,
          cachedAt: now,
          cacheExpiresAt: new Date(now.getTime() + TRACK_CACHE_TTL_MS),
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true }
    );
  }
  return cachedTrack ? { ...dto, _id: cachedTrack._id } : dto;
};

const createOAuthState = (userId, provider) => {
  const state = jwt.sign(
    { sub: userId.toString(), provider, purpose: 'music-oauth' },
    env.JWT_ACCESS_SECRET,
    { expiresIn: '10m', jwtid: crypto.randomUUID() }
  );
  return state;
};

const getConnectUrl = (providerName, user) => {
  const provider = getProvider(providerName);
  const state = createOAuthState(user._id, providerName);
  return provider.getAuthUrl(state);
};

const consumeOAuthState = (state, providerName) => {
  let decoded;
  try {
    decoded = jwt.verify(state, env.JWT_ACCESS_SECRET);
  } catch (error) {
    if (error.name === 'TokenExpiredError' || error.name === 'JsonWebTokenError') {
      throw ApiError.badRequest(
        'OAuth state is invalid or expired. Please reconnect your account.'
      );
    }
    throw error;
  }

  if (
    decoded.purpose !== 'music-oauth' ||
    decoded.provider !== providerName ||
    !decoded.sub ||
    !decoded.jti
  ) {
    throw ApiError.badRequest('OAuth state is invalid for this provider.');
  }

  const now = Date.now();
  for (const [jti, expiresAt] of consumedOAuthStates) {
    if (expiresAt <= now) consumedOAuthStates.delete(jti);
  }
  if (consumedOAuthStates.has(decoded.jti)) {
    throw ApiError.badRequest('OAuth state has already been used.');
  }
  consumedOAuthStates.set(decoded.jti, now + OAUTH_STATE_TTL_MS);
  return decoded.sub;
};

const completeOAuth = async (providerName, { code, state }) => {
  const userId = consumeOAuthState(state, providerName);
  const provider = getProvider(providerName);
  const tokenPayload = await provider.exchangeCode(code);
  if (
    !tokenPayload.access_token ||
    !tokenPayload.refresh_token ||
    !Number.isFinite(Number(tokenPayload.expires_in)) ||
    Number(tokenPayload.expires_in) <= 0
  ) {
    throw new ApiError(502, 'Music provider did not return refreshable OAuth credentials.');
  }

  const profile = await provider.getCurrentUser(tokenPayload.access_token);
  let connection = await MusicConnection.findOne({ user: userId, provider: providerName });
  if (!connection) connection = new MusicConnection({ user: userId, provider: providerName });
  connection.providerUserId = profile.id || '';
  connection.scope = (tokenPayload.scope || '').split(' ').filter(Boolean);
  connection.profileUrl = profile.external_urls?.spotify || '';
  connection.product = profile.product || 'premium';
  connection.isConnected = true;
  connection.setTokens(
    tokenPayload.access_token,
    tokenPayload.refresh_token,
    new Date(Date.now() + tokenPayload.expires_in * 1000)
  );
  await connection.save();

  return {
    provider: providerName,
    providerUserId: connection.providerUserId,
    isConnected: connection.isConnected,
    expiresAt: connection.expiresAt,
  };
};

const getUserAccessToken = async (userId, providerName) => {
  const provider = getProvider(providerName);
  const connection = await MusicConnection.findOne({
    user: userId,
    provider: providerName,
    isConnected: true,
  }).select(
    '+encryptedAccessToken +encryptedRefreshToken +iv +refreshIv +accessAuthTag +refreshAuthTag'
  );
  if (!connection)
    throw ApiError.notFound('No connected music account was found for this provider.');

  const tokens = connection.getDecryptedTokens();
  if (connection.expiresAt.getTime() > Date.now() + 60000) return tokens.accessToken;

  const refreshKey = `${providerName}:${userId.toString()}`;
  const pendingRefresh = tokenRefreshRequests.get(refreshKey);
  if (pendingRefresh) return pendingRefresh;

  const refreshRequest = (async () => {
    const refreshed = await provider.refreshToken(tokens.refreshToken);
    if (
      !refreshed.access_token ||
      !Number.isFinite(Number(refreshed.expires_in)) ||
      Number(refreshed.expires_in) <= 0
    ) {
      throw new ApiError(502, 'Music provider did not return a refreshed access token.');
    }
    connection.setTokens(
      refreshed.access_token,
      refreshed.refresh_token || tokens.refreshToken,
      new Date(Date.now() + refreshed.expires_in * 1000)
    );
    await connection.save();
    return refreshed.access_token;
  })();
  tokenRefreshRequests.set(refreshKey, refreshRequest);
  try {
    return await refreshRequest;
  } finally {
    if (tokenRefreshRequests.get(refreshKey) === refreshRequest) {
      tokenRefreshRequests.delete(refreshKey);
    }
  }
};

const disconnect = async (providerName, userId) => {
  getProvider(providerName);
  const result = await MusicConnection.findOneAndDelete({ provider: providerName, user: userId });
  return { provider: providerName, disconnected: Boolean(result) };
};

const getConnections = async (userId) =>
  MusicConnection.find({ user: userId, isConnected: true })
    .select('provider providerUserId profileUrl product isConnected')
    .lean();

const clearSearchCache = () => searchCache.clear();

module.exports = {
  getSearchResults,
  getTrack,
  getConnectUrl,
  completeOAuth,
  getUserAccessToken,
  disconnect,
  getConnections,
  clearSearchCache,
};
