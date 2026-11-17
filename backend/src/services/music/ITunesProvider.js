const ApiError = require('../../utils/ApiError');
const MusicProvider = require('./MusicProvider');
const { fetchJson } = require('./providerUtils');

const normalizeITunesItem = (item, type = 'track') => {
  const isAlbum = type === 'album';
  const isPodcast = type === 'podcast';
  const artwork = item.artworkUrl600 || item.artworkUrl100 || item.artworkUrl60 || null;
  return {
    provider: 'itunes',
    externalId: String(isAlbum || isPodcast ? item.collectionId : item.trackId),
    title: isAlbum || isPodcast ? item.collectionName || item.trackName : item.trackName,
    artist: isPodcast
      ? item.artistName || 'Podcast'
      : item.artistName || item.collectionArtistName || 'Unknown artist',
    album: item.collectionName || '',
    artwork: artwork ? artwork.replace(/\/\d+x\d+bb\./, '/600x600bb.') : null,
    durationMs: item.trackTimeMillis || 0,
    previewUrl: item.previewUrl || null,
    uri:
      item.trackViewUrl || item.collectionViewUrl || `itunes:${item.trackId || item.collectionId}`,
  };
};

class ITunesProvider extends MusicProvider {
  async search({ q, type = 'track', limit = 20, offset = 0 }) {
    if (offset >= 200) {
      throw ApiError.badRequest('iTunes search supports offsets below 200.');
    }
    const entity = type === 'album' ? 'album' : type === 'podcast' ? 'podcast' : 'song';
    const media = type === 'podcast' ? 'podcast' : 'music';
    const requestedLimit = Math.min(limit + offset, 200);
    const params = new URLSearchParams({
      term: q,
      media,
      entity,
      limit: String(requestedLimit),
    });
    const payload = await fetchJson(`https://itunes.apple.com/search?${params}`);
    const items = (payload.results || []).slice(offset, offset + limit);
    return items
      .filter((item) => (type === 'album' ? item.collectionId : item.trackId || item.collectionId))
      .map((item) => normalizeITunesItem(item, type));
  }

  async getTrack(externalId) {
    if (!/^\d+$/.test(externalId)) {
      throw ApiError.badRequest('iTunes track IDs must be numeric.');
    }
    const params = new URLSearchParams({ id: externalId });
    const payload = await fetchJson(`https://itunes.apple.com/lookup?${params}`);
    const item = payload.results?.[0];
    if (!item) throw ApiError.notFound('Track was not found at iTunes.');
    return normalizeITunesItem(item, item.wrapperType === 'collection' ? 'album' : 'track');
  }

  getAuthUrl() {
    throw ApiError.badRequest('The iTunes provider does not require account authorization.');
  }

  exchangeCode() {
    throw ApiError.badRequest('The iTunes provider does not support OAuth.');
  }

  refreshToken() {
    throw ApiError.badRequest('The iTunes provider does not support OAuth.');
  }
}

module.exports = { ITunesProvider, normalizeITunesItem };
