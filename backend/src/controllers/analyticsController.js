const analyticsService = require('../services/analyticsService');
const listenSessionService = require('../services/listenSessionService');
const ApiResponse = require('../utils/ApiResponse');
const asyncHandler = require('../utils/asyncHandler');

const heartbeat = asyncHandler(async (req, res) => {
  const session = await listenSessionService.heartbeat(req.body, req.user);
  return ApiResponse.success(res, 'Listening session heartbeat recorded', { session });
});

const getMyAnalytics = asyncHandler(async (req, res) => {
  const analytics = await analyticsService.getMyAnalytics(req.user, req.query.range || '30d');
  return ApiResponse.success(res, 'Personal listening analytics retrieved', analytics);
});

const getRoomAnalytics = asyncHandler(async (req, res) => {
  const analytics = await analyticsService.getRoomAnalytics(req.params.roomId, req.user);
  return ApiResponse.success(res, 'Room analytics retrieved', analytics);
});

const getTopRooms = asyncHandler(async (req, res) => {
  const { rooms, meta } = await analyticsService.getTopRooms(req.query);
  return ApiResponse.success(res, 'Top rooms retrieved', { rooms }, meta);
});

const getTopTracks = asyncHandler(async (req, res) => {
  const tracks = await analyticsService.getTopTracks(req.query);
  return ApiResponse.success(res, 'Top tracks retrieved', tracks);
});

module.exports = { heartbeat, getMyAnalytics, getRoomAnalytics, getTopRooms, getTopTracks };
