const playlistService = require('../services/playlistService');
const ApiResponse = require('../utils/ApiResponse');
const asyncHandler = require('../utils/asyncHandler');

/**
 * Create a new playlist
 * POST /api/v1/playlists
 */
const createPlaylist = asyncHandler(async (req, res) => {
  const playlist = await playlistService.createPlaylist(req.body, req.user._id);
  return ApiResponse.created(res, 'Playlist created successfully', { playlist });
});

/**
 * Get all playlists with filters & pagination
 * GET /api/v1/playlists
 */
const getPlaylists = asyncHandler(async (req, res) => {
  const { playlists, meta } = await playlistService.getPlaylists(req.query, req.user._id);
  return ApiResponse.success(res, 'Playlists retrieved successfully', { playlists }, meta);
});

/**
 * Get playlist by ID
 * GET /api/v1/playlists/:id
 */
const getPlaylistById = asyncHandler(async (req, res) => {
  const playlist = await playlistService.getPlaylistById(req.params.id, req.user?._id);
  return ApiResponse.success(res, 'Playlist retrieved successfully', { playlist });
});

/**
 * Update playlist details
 * PATCH /api/v1/playlists/:id
 */
const updatePlaylist = asyncHandler(async (req, res) => {
  const playlist = await playlistService.updatePlaylist(req.params.id, req.body, req.user._id);
  return ApiResponse.success(res, 'Playlist updated successfully', { playlist });
});

/**
 * Delete playlist
 * DELETE /api/v1/playlists/:id
 */
const deletePlaylist = asyncHandler(async (req, res) => {
  const result = await playlistService.deletePlaylist(req.params.id, req.user);
  return ApiResponse.success(res, result.message);
});

/**
 * Add track to playlist
 * POST /api/v1/playlists/:id/tracks
 */
const addTrack = asyncHandler(async (req, res) => {
  const playlist = await playlistService.addTrackToPlaylist(req.params.id, req.body, req.user._id);
  return ApiResponse.success(res, 'Track added to playlist successfully', { playlist });
});

/**
 * Remove track from playlist
 * DELETE /api/v1/playlists/:id/tracks/:trackId
 */
const removeTrack = asyncHandler(async (req, res) => {
  const playlist = await playlistService.removeTrackFromPlaylist(
    req.params.id,
    req.params.trackId,
    req.user._id
  );
  return ApiResponse.success(res, 'Track removed from playlist successfully', { playlist });
});

/**
 * Reorder tracks in playlist
 * PUT /api/v1/playlists/:id/tracks/reorder
 */
const reorderTracks = asyncHandler(async (req, res) => {
  const playlist = await playlistService.reorderTracks(
    req.params.id,
    req.body.orderedTrackItemIds,
    req.user._id
  );
  return ApiResponse.success(res, 'Tracks reordered successfully', { playlist });
});

const updatePlaylistTracks = asyncHandler(async (req, res) => {
  const playlist = await playlistService.updatePlaylistTracks(
    req.params.id,
    req.body,
    req.user._id
  );
  return ApiResponse.success(res, 'Playlist tracks updated successfully', { playlist });
});

const savePlaylist = asyncHandler(async (req, res) => {
  const result = await playlistService.savePlaylist(req.params.id, req.user._id);
  return ApiResponse.success(res, 'Playlist saved to your library', result);
});

/**
 * Add or update collaborator
 * POST /api/v1/playlists/:id/collaborators
 */
const addCollaborator = asyncHandler(async (req, res) => {
  const playlist = await playlistService.addCollaborator(req.params.id, req.body, req.user._id);
  return ApiResponse.success(res, 'Collaborator added/updated successfully', { playlist });
});

/**
 * Generate AI smart playlist via Gemini
 * POST /api/v1/playlists/generate-ai
 */
const generateAiPlaylist = asyncHandler(async (req, res) => {
  const playlist = await playlistService.generateAiPlaylist(req.body, req.user._id);
  return ApiResponse.created(res, 'Smart playlist generated successfully with Gemini AI', {
    playlist,
  });
});

module.exports = {
  createPlaylist,
  getPlaylists,
  getPlaylistById,
  updatePlaylist,
  deletePlaylist,
  addTrack,
  removeTrack,
  reorderTracks,
  updatePlaylistTracks,
  savePlaylist,
  addCollaborator,
  generateAiPlaylist,
};
