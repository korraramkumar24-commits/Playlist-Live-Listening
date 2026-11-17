const express = require('express');
const playlistController = require('../controllers/playlistController');
const { protect } = require('../middleware/auth');
const validate = require('../middleware/validate');
const {
  createPlaylistValidator,
  updatePlaylistValidator,
  addTrackValidator,
  reorderTracksValidator,
  listPlaylistsValidator,
  playlistIdParamValidator,
  removeTrackParamsValidator,
  updatePlaylistTracksValidator,
  collaboratorValidator,
  aiPlaylistValidator,
} = require('../validators/playlistValidators');

const router = express.Router();

// AI Generation endpoint
router.post(
  '/generate-ai',
  protect,
  validate(aiPlaylistValidator),
  playlistController.generateAiPlaylist
);

// Standard CRUD
router.get('/', protect, validate(listPlaylistsValidator), playlistController.getPlaylists);
router.post('/', protect, validate(createPlaylistValidator), playlistController.createPlaylist);
router.get('/:id', validate(playlistIdParamValidator), playlistController.getPlaylistById);
router.put('/:id', protect, validate(updatePlaylistValidator), playlistController.updatePlaylist);
router.patch('/:id', protect, validate(updatePlaylistValidator), playlistController.updatePlaylist);
router.delete(
  '/:id',
  protect,
  validate(playlistIdParamValidator),
  playlistController.deletePlaylist
);
router.post(
  '/:id/save',
  protect,
  validate(playlistIdParamValidator),
  playlistController.savePlaylist
);

// Atomic playlist track-operation API (add, remove, reorder)
router.patch(
  '/:id/tracks',
  protect,
  validate(updatePlaylistTracksValidator),
  playlistController.updatePlaylistTracks
);

// Track management in playlist
router.post('/:id/tracks', protect, validate(addTrackValidator), playlistController.addTrack);
router.delete(
  '/:id/tracks/:trackId',
  protect,
  validate(removeTrackParamsValidator),
  playlistController.removeTrack
);
router.put(
  '/:id/tracks/reorder',
  protect,
  validate(reorderTracksValidator),
  playlistController.reorderTracks
);

// Collaborator management
router.post(
  '/:id/collaborators',
  protect,
  validate(collaboratorValidator),
  playlistController.addCollaborator
);

module.exports = router;
