const { body, param, query } = require('express-validator');

const heartbeatValidator = [
  body('roomId').isString().trim().notEmpty().withMessage('roomId is required'),
];

const personalAnalyticsValidator = [
  query('range').optional().isIn(['7d', '30d', 'all']).withMessage('range must be 7d, 30d, or all'),
];

const roomAnalyticsValidator = [
  param('roomId').isMongoId().withMessage('roomId must be a valid room ID'),
];

const topRoomsValidator = [
  query('page').optional().isInt({ min: 1 }).withMessage('page must be positive'),
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('limit must be 1 to 100'),
];

const topTracksValidator = [
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('limit must be 1 to 100'),
];

module.exports = {
  heartbeatValidator,
  personalAnalyticsValidator,
  roomAnalyticsValidator,
  topRoomsValidator,
  topTracksValidator,
};
