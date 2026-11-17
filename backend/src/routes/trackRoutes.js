const express = require('express');
const trackController = require('../controllers/trackController');
const { protect } = require('../middleware/auth');
const validate = require('../middleware/validate');
const {
  createTrackValidator,
  searchTracksValidator,
  trackIdParamValidator,
} = require('../validators/trackValidators');

const router = express.Router();

// Search & list catalog tracks (public or protected, protects adds user info)
router.get('/', validate(searchTracksValidator), trackController.searchTracks);
router.get('/:id', validate(trackIdParamValidator), trackController.getTrackById);

// Protected Track management
router.post('/', protect, validate(createTrackValidator), trackController.createTrack);
router.delete('/:id', protect, validate(trackIdParamValidator), trackController.deleteTrack);
router.post('/seed', protect, trackController.seedTracks);

module.exports = router;
