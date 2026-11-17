const express = require('express');
const discoveryController = require('../controllers/discoveryController');
const { protect } = require('../middleware/auth');
const validate = require('../middleware/validate');
const {
  roomDiscoveryValidator,
  trendingValidator,
  searchValidator,
  recommendedValidator,
  joinByCodeValidator,
} = require('../validators/discoveryValidators');

const router = express.Router();

router.get('/rooms', validate(roomDiscoveryValidator), discoveryController.listRooms);
router.get('/trending', validate(trendingValidator), discoveryController.trending);
router.get('/search', validate(searchValidator), discoveryController.search);
router.get('/genres', discoveryController.genres);
router.post(
  '/join-by-code',
  protect,
  validate(joinByCodeValidator),
  discoveryController.joinByCode
);
router.get(
  '/recommended',
  protect,
  validate(recommendedValidator),
  discoveryController.recommended
);

module.exports = router;
