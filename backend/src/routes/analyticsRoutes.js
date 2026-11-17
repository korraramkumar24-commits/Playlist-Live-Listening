const express = require('express');
const analyticsController = require('../controllers/analyticsController');
const { protect } = require('../middleware/auth');
const validate = require('../middleware/validate');
const {
  heartbeatValidator,
  personalAnalyticsValidator,
  roomAnalyticsValidator,
  topRoomsValidator,
  topTracksValidator,
} = require('../validators/analyticsValidators');

const router = express.Router();

router.post(
  '/sessions/heartbeat',
  protect,
  validate(heartbeatValidator),
  analyticsController.heartbeat
);
router.get(
  '/me',
  protect,
  validate(personalAnalyticsValidator),
  analyticsController.getMyAnalytics
);
router.get(
  '/rooms/:roomId',
  protect,
  validate(roomAnalyticsValidator),
  analyticsController.getRoomAnalytics
);
router.get('/top-rooms', validate(topRoomsValidator), analyticsController.getTopRooms);
router.get('/top-tracks', validate(topTracksValidator), analyticsController.getTopTracks);

module.exports = router;
