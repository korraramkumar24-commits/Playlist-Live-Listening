const { body, query } = require('express-validator');

const pagination = [
  query('page').optional().isInt({ min: 1 }).withMessage('page must be positive'),
  query('limit')
    .optional()
    .isInt({ min: 1, max: 100 })
    .withMessage('limit must be between 1 and 100'),
];

const roomDiscoveryValidator = [
  ...pagination,
  query('genre').optional().trim().isLength({ min: 1, max: 50 }),
  query('type').optional().isIn(['music', 'podcast']),
  query('minListeners').optional().isInt({ min: 0, max: 10000 }),
  query('language').optional().trim().isLength({ min: 2, max: 32 }),
  query('sort').optional().isIn(['listeners', 'newest']),
];

const trendingValidator = [...pagination];
const searchValidator = [
  ...pagination,
  query('q')
    .isString()
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage('q must be 2 to 100 characters'),
];
const recommendedValidator = [...pagination];
const joinByCodeValidator = [
  body('inviteCode')
    .isString()
    .trim()
    .isLength({ min: 4, max: 64 })
    .withMessage('inviteCode must be between 4 and 64 characters'),
];

module.exports = {
  roomDiscoveryValidator,
  trendingValidator,
  searchValidator,
  recommendedValidator,
  joinByCodeValidator,
};
