const discoveryService = require('../services/discoveryService');
const ApiResponse = require('../utils/ApiResponse');
const asyncHandler = require('../utils/asyncHandler');

const listRooms = asyncHandler(async (req, res) => {
  const { rooms, meta } = await discoveryService.listRooms(req.query);
  return ApiResponse.success(res, 'Live rooms discovered successfully', { rooms }, meta);
});

const trending = asyncHandler(async (req, res) => {
  const { rooms, meta } = await discoveryService.getTrendingRooms(req.query);
  return ApiResponse.success(res, 'Trending rooms retrieved successfully', { rooms }, meta);
});

const search = asyncHandler(async (req, res) => {
  const { rooms, meta } = await discoveryService.searchRooms(req.query);
  return ApiResponse.success(res, 'Room search completed successfully', { rooms }, meta);
});

const genres = asyncHandler(async (_req, res) => {
  const genresList = await discoveryService.getGenres();
  return ApiResponse.success(res, 'Live room genres retrieved successfully', {
    genres: genresList,
  });
});

const joinByCode = asyncHandler(async (req, res) => {
  const room = await discoveryService.joinByCode(req.body.inviteCode, req.user);
  return ApiResponse.success(res, 'Joined room successfully', { room });
});

const recommended = asyncHandler(async (req, res) => {
  const { rooms, basedOnGenres, meta } = await discoveryService.getRecommendedRooms(
    req.user,
    req.query
  );
  return ApiResponse.success(
    res,
    'Recommended rooms retrieved successfully',
    { rooms, basedOnGenres },
    meta
  );
});

module.exports = { listRooms, trending, search, genres, joinByCode, recommended };
