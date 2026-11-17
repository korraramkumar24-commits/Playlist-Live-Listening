const trackService = require('../services/trackService');
const ApiResponse = require('../utils/ApiResponse');
const asyncHandler = require('../utils/asyncHandler');

/**
 * Create track
 * POST /api/v1/tracks
 */
const createTrack = asyncHandler(async (req, res) => {
  const track = await trackService.createTrack(req.body, req.user._id);
  return ApiResponse.created(res, 'Track created successfully', { track });
});

/**
 * Search tracks with filters and pagination
 * GET /api/v1/tracks
 */
const searchTracks = asyncHandler(async (req, res) => {
  const { tracks, meta } = await trackService.searchTracks(req.query);
  return ApiResponse.success(res, 'Tracks retrieved successfully', { tracks }, meta);
});

/**
 * Get track by ID
 * GET /api/v1/tracks/:id
 */
const getTrackById = asyncHandler(async (req, res) => {
  const track = await trackService.getTrackById(req.params.id);
  return ApiResponse.success(res, 'Track retrieved successfully', { track });
});

/**
 * Delete track
 * DELETE /api/v1/tracks/:id
 */
const deleteTrack = asyncHandler(async (req, res) => {
  const result = await trackService.deleteTrack(req.params.id, req.user);
  return ApiResponse.success(res, result.message);
});

/**
 * Seed sample catalog tracks
 * POST /api/v1/tracks/seed
 */
const seedTracks = asyncHandler(async (req, res) => {
  const result = await trackService.seedSampleTracks(req.user._id);
  return ApiResponse.success(res, result.message, result);
});

module.exports = {
  createTrack,
  searchTracks,
  getTrackById,
  deleteTrack,
  seedTracks,
};
