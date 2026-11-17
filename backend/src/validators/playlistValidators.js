const { body, param, query } = require('express-validator');

const createPlaylistValidator = [
  body('name')
    .trim()
    .notEmpty()
    .withMessage('Playlist name is required')
    .isLength({ min: 1, max: 100 })
    .withMessage('Playlist name must be between 1 and 100 characters'),
  body('description')
    .optional()
    .trim()
    .isLength({ max: 500 })
    .withMessage('Description cannot exceed 500 characters'),
  body('isPublic').optional().isBoolean().withMessage('isPublic must be a boolean'),
  body('coverUrl').optional().trim().isURL().withMessage('coverUrl must be a valid URL'),
  body('coverImage').optional().trim().isURL().withMessage('coverImage must be a valid URL'),
  body('tags').optional().isArray().withMessage('tags must be an array of strings'),
];

const updatePlaylistValidator = [
  param('id').isMongoId().withMessage('Invalid playlist ID format'),
  body('name')
    .optional()
    .trim()
    .isLength({ min: 1, max: 100 })
    .withMessage('Playlist name must be between 1 and 100 characters'),
  body('description').optional().trim().isLength({ max: 500 }),
  body('isPublic').optional().isBoolean(),
  body('coverUrl').optional().trim().isURL(),
  body('coverImage').optional().trim().isURL(),
  body('tags').optional().isArray(),
];

const addTrackValidator = [
  param('id').isMongoId().withMessage('Invalid playlist ID format'),
  body('trackId')
    .notEmpty()
    .withMessage('trackId is required')
    .isMongoId()
    .withMessage('Invalid trackId format'),
  body('notes').optional().trim().isLength({ max: 200 }),
];

const reorderTracksValidator = [
  param('id').isMongoId().withMessage('Invalid playlist ID format'),
  body('orderedTrackItemIds')
    .isArray({ min: 1 })
    .withMessage('orderedTrackItemIds must be a non-empty array of item IDs'),
];

const listPlaylistsValidator = [
  query('page').optional().isInt({ min: 1 }).withMessage('page must be positive'),
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('limit must be 1 to 100'),
  query('search').optional().trim().isLength({ max: 100 }),
  query('filter')
    .optional()
    .isIn(['my', 'saved', 'library', 'collaborations'])
    .withMessage('filter must be my, saved, library, or collaborations'),
  query('sort').optional().isString().isLength({ max: 50 }),
];

const playlistIdParamValidator = [
  param('id').isMongoId().withMessage('Invalid playlist ID format'),
];
const removeTrackParamsValidator = [
  ...playlistIdParamValidator,
  param('trackId').isMongoId().withMessage('Invalid track or playlist item ID'),
];

const updatePlaylistTracksValidator = [
  ...playlistIdParamValidator,
  body('op').isIn(['add', 'remove', 'reorder']).withMessage('op must be add, remove, or reorder'),
  body('tracks')
    .if((_value, { req }) => ['add', 'remove'].includes(req.body.op))
    .isArray({ min: 1, max: 100 })
    .withMessage('tracks must contain 1 to 100 track IDs'),
  body('tracks.*')
    .if((_value, { req }) => ['add', 'remove'].includes(req.body.op))
    .isMongoId()
    .withMessage('each track must be a valid Mongo ID'),
  body('tracks')
    .if((_value, { req }) => req.body.op === 'reorder')
    .optional()
    .isArray({ min: 1, max: 500 })
    .withMessage('tracks must contain playlist item IDs'),
  body('tracks.*')
    .if((_value, { req }) => req.body.op === 'reorder')
    .optional()
    .isMongoId()
    .withMessage('each playlist item must be a valid Mongo ID'),
  body('from')
    .if((_value, { req }) => req.body.op === 'reorder')
    .optional()
    .isInt({ min: 0 }),
  body('to')
    .if((_value, { req }) => req.body.op === 'reorder')
    .optional()
    .isInt({ min: 0 }),
  body().custom((value) => {
    if (
      value.op === 'reorder' &&
      !value.tracks &&
      (value.from === undefined || value.to === undefined)
    ) {
      throw new Error('reorder requires a complete tracks list or both from and to positions');
    }
    return true;
  }),
];

const collaboratorValidator = [
  param('id').isMongoId().withMessage('Invalid playlist ID format'),
  body('collaboratorId')
    .notEmpty()
    .withMessage('collaboratorId is required')
    .isMongoId()
    .withMessage('Invalid collaboratorId format'),
  body('role')
    .optional()
    .isIn(['editor', 'viewer'])
    .withMessage('Role must be either editor or viewer'),
];

const aiPlaylistValidator = [
  body('prompt').optional().trim().isLength({ max: 300 }),
  body('mood').optional().trim(),
  body('genre').optional().trim(),
  body('count')
    .optional()
    .isInt({ min: 3, max: 15 })
    .withMessage('Track count must be between 3 and 15'),
];

module.exports = {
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
};
