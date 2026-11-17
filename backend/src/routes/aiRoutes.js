const express = require('express');
const aiController = require('../controllers/aiController');
const { protect } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { aiLimiter } = require('../middleware/rateLimiter');
const {
  chatValidator,
  recommendationValidator,
  playlistValidator,
  roomIdParamValidator,
  moderationValidator,
} = require('../validators/aiValidators');

const router = express.Router();

router.use(aiLimiter);

router.post('/chat/stream', protect, validate(chatValidator), aiController.chatStream);
router.post('/chat', protect, validate(chatValidator), aiController.chat);
router.post(
  '/recommend-tracks',
  protect,
  validate(recommendationValidator),
  aiController.recommendTracks
);
router.post(
  '/generate-playlist',
  protect,
  validate(playlistValidator),
  aiController.generatePlaylist
);
router.post(
  '/rooms/:roomId/summary',
  protect,
  validate(roomIdParamValidator),
  aiController.summarizeRoom
);
router.post('/moderate', protect, validate(moderationValidator), aiController.moderate);
router.post(
  '/rooms/:roomId/describe',
  protect,
  validate(roomIdParamValidator),
  aiController.describeRoom
);

module.exports = router;
