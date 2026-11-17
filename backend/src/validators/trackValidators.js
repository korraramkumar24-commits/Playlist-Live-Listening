const { body, param, query } = require('express-validator');

const createTrackValidator = [
  body('title')
    .trim()
    .notEmpty()
    .withMessage('Track title is required')
    .isLength({ max: 150 })
    .withMessage('Title cannot exceed 150 characters'),
  body('artist')
    .trim()
    .notEmpty()
    .withMessage('Artist name is required')
    .isLength({ max: 150 })
    .withMessage('Artist cannot exceed 150 characters'),
  body('album').optional().trim().isLength({ max: 150 }),
  body('durationMs')
    .notEmpty()
    .withMessage('durationMs is required')
    .isInt({ min: 1000 })
    .withMessage('durationMs must be an integer of at least 1000 ms'),
  body('uri').trim().notEmpty().withMessage('Track audio URI or identifier is required'),
  body('genre').optional().trim(),
  body('coverUrl').optional().trim().isURL().withMessage('coverUrl must be a valid URL'),
  body('bpm').optional().isInt({ min: 40, max: 260 }).withMessage('bpm must be between 40 and 260'),
  body('energy')
    .optional()
    .isFloat({ min: 0, max: 1 })
    .withMessage('energy must be a float between 0 and 1'),
];

const searchTracksValidator = [
  query('search').optional().trim(),
  query('genre').optional().trim(),
  query('page').optional().isInt({ min: 1 }),
  query('limit').optional().isInt({ min: 1, max: 100 }),
];

const trackIdParamValidator = [param('id').isMongoId().withMessage('Invalid track ID format')];

module.exports = {
  createTrackValidator,
  searchTracksValidator,
  trackIdParamValidator,
};
