const express = require('express');
const musicController = require('../controllers/musicController');
const { protect } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { musicLimiter } = require('../middleware/rateLimiter');
const {
  providerParam,
  searchMusicValidator,
  trackParams,
  callbackValidator,
} = require('../validators/musicValidators');

const router = express.Router();
router.use(musicLimiter);

router.get('/search', validate(searchMusicValidator), musicController.search);
router.get('/tracks/:provider/:externalId', validate(trackParams), musicController.getTrack);
router.get('/connections', protect, musicController.connections);
router.get('/connect/:provider', protect, validate(providerParam), musicController.connect);
router.get('/callback/:provider', validate(callbackValidator), musicController.callback);
router.delete('/connect/:provider', protect, validate(providerParam), musicController.disconnect);

module.exports = router;
