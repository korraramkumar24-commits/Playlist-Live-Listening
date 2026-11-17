const musicService = require('../services/musicService');
const ApiError = require('../utils/ApiError');
const ApiResponse = require('../utils/ApiResponse');
const asyncHandler = require('../utils/asyncHandler');

const search = asyncHandler(async (req, res) => {
  const result = await musicService.getSearchResults({
    q: req.query.q,
    type: req.query.type || 'track',
    provider: req.query.provider,
    limit: Number(req.query.limit) || 20,
    offset: Number(req.query.offset) || 0,
  });
  const { provider, results, limit, offset } = result;
  return ApiResponse.success(
    res,
    'Music search completed successfully',
    { provider, results },
    { limit, offset, count: results.length }
  );
});

const getTrack = asyncHandler(async (req, res) => {
  const track = await musicService.getTrack(req.params.provider, req.params.externalId);
  return ApiResponse.success(res, 'Track retrieved successfully', { track });
});

const connect = asyncHandler(async (req, res) => {
  const url = musicService.getConnectUrl(req.params.provider, req.user);
  return ApiResponse.success(res, 'Music provider authorization URL created', {
    provider: req.params.provider,
    url,
  });
});

const callback = asyncHandler(async (req, res) => {
  if (req.query.error) {
    throw ApiError.badRequest(`Music provider authorization failed: ${req.query.error}`);
  }
  const connection = await musicService.completeOAuth(req.params.provider, req.query);
  return ApiResponse.success(res, 'Music account connected successfully', { connection });
});

const disconnect = asyncHandler(async (req, res) => {
  const result = await musicService.disconnect(req.params.provider, req.user._id);
  return ApiResponse.success(res, 'Music account disconnected successfully', result);
});

const connections = asyncHandler(async (req, res) => {
  const result = await musicService.getConnections(req.user._id);
  return ApiResponse.success(res, 'Connected music accounts retrieved successfully', {
    connections: result,
  });
});

module.exports = { search, getTrack, connect, callback, disconnect, connections };
