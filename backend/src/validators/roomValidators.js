const { body, param, query } = require('express-validator');

const createRoomValidator = [
  body('name')
    .optional()
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage('Room name must be between 2 and 100 characters'),
  body('title')
    .optional()
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage('Room title must be between 2 and 100 characters'),
  body().custom((value) => {
    if (!value.name && !value.title) {
      throw new Error('Room title or name is required');
    }
    return true;
  }),
  body('description').optional().trim().isLength({ max: 500 }),
  body('language').optional().trim().isLength({ min: 2, max: 32 }),
  body('type')
    .optional()
    .isIn(['music', 'podcast'])
    .withMessage('type must be either music or podcast'),
  body('isPublic').optional().isBoolean().withMessage('isPublic must be a boolean'),
  body('isPrivate').optional().isBoolean().withMessage('isPrivate must be a boolean'),
  body('genres').optional().isArray().withMessage('genres must be an array of strings'),
  body('genre').optional(),
  body('tags').optional().isArray().withMessage('tags must be an array of strings'),
  body('chatEnabled').optional().isBoolean().withMessage('chatEnabled must be a boolean'),
  body('queueMode')
    .optional()
    .isIn(['host-only', 'open', 'vote'])
    .withMessage('queueMode must be one of: host-only, open, vote'),
  body('maxParticipants')
    .optional()
    .isInt({ min: 2, max: 200 })
    .withMessage('maxParticipants must be between 2 and 200'),
  body('passcode')
    .optional()
    .trim()
    .isLength({ min: 4, max: 20 })
    .withMessage('Passcode must be between 4 and 20 characters'),
  body('playlistId').optional().isMongoId().withMessage('playlistId must be a valid Mongo ID'),
];

const updateRoomValidator = [
  param('roomId').optional().trim().notEmpty(),
  param('id').optional().trim().notEmpty(),
  body('title').optional().trim().isLength({ min: 2, max: 100 }),
  body('name').optional().trim().isLength({ min: 2, max: 100 }),
  body('description').optional().trim().isLength({ max: 500 }),
  body('language').optional().trim().isLength({ min: 2, max: 32 }),
  body('type').optional().isIn(['music', 'podcast']),
  body('isPublic').optional().isBoolean(),
  body('isPrivate').optional().isBoolean(),
  body('chatEnabled').optional().isBoolean(),
  body('queueMode').optional().isIn(['host-only', 'open', 'vote']),
  body('maxParticipants').optional().isInt({ min: 2, max: 200 }),
  body('genres').optional().isArray(),
  body('tags').optional().isArray(),
];

const joinRoomValidator = [
  body('codeOrId').optional().trim(),
  body('inviteCode').optional().trim(),
  body('passcode').optional().trim(),
];

const playbackValidator = [
  body('action')
    .notEmpty()
    .withMessage('Playback action is required')
    .isIn(['play', 'pause', 'seek', 'skip', 'next', 'previous'])
    .withMessage('Action must be one of: play, pause, seek, skip, next, previous'),
  body('position')
    .optional()
    .isFloat({ min: 0 })
    .withMessage('Position must be a non-negative number of seconds'),
  body('positionMs')
    .optional()
    .isFloat({ min: 0 })
    .withMessage('positionMs must be a non-negative number of milliseconds'),
];

const queueValidator = [
  body('trackId').optional().isMongoId().withMessage('trackId must be a valid Mongo ID'),
  body('title').optional().trim().notEmpty().withMessage('title cannot be empty'),
  body('artist').optional().trim().notEmpty().withMessage('artist cannot be empty'),
  body('durationMs')
    .optional()
    .isInt({ min: 1000 })
    .withMessage('durationMs must be at least 1000 milliseconds'),
  body('externalId').optional().trim(),
  body('provider')
    .optional()
    .isIn(['spotify', 'itunes', 'apple', 'youtube', 'custom'])
    .withMessage('provider must be spotify, itunes, apple, youtube, or custom'),
  body('artwork').optional().trim(),
  body('albumArt').optional().trim(),
  body().custom((value) => {
    const hasExternalTrackReference = value.provider && value.externalId;
    if (!value.trackId && !hasExternalTrackReference && (!value.title || !value.artist)) {
      throw new Error(
        'Provide trackId, provider and externalId, or both title and artist to enqueue a track'
      );
    }
    return true;
  }),
];

const importPlaylistValidator = [
  param('roomId')
    .optional()
    .trim()
    .custom((value) => /^[a-f\d]{24}$/i.test(value) || /^JAM-[a-z\d]{6}$/i.test(value)),
  param('id')
    .optional()
    .trim()
    .custom((value) => /^[a-f\d]{24}$/i.test(value) || /^JAM-[a-z\d]{6}$/i.test(value)),
  body('playlistId').isMongoId().withMessage('playlistId must be a valid playlist ID'),
];

const saveRoomHistoryValidator = [
  param('roomId')
    .optional()
    .trim()
    .custom((value) => /^[a-f\d]{24}$/i.test(value) || /^JAM-[a-z\d]{6}$/i.test(value)),
  param('id')
    .optional()
    .trim()
    .custom((value) => /^[a-f\d]{24}$/i.test(value) || /^JAM-[a-z\d]{6}$/i.test(value)),
  body('name')
    .trim()
    .notEmpty()
    .isLength({ min: 1, max: 100 })
    .withMessage('name is required and must be at most 100 characters'),
  body('description').optional().trim().isLength({ max: 500 }),
  body('isPublic').optional().isBoolean().withMessage('isPublic must be a boolean'),
];

const queuePaginationValidator = [
  query('page').optional().isInt({ min: 1 }).withMessage('page must be a positive integer'),
  query('limit')
    .optional()
    .isInt({ min: 1, max: 100 })
    .withMessage('limit must be between 1 and 100'),
];

const voteValidator = [
  body('value')
    .optional()
    .isIn([1, -1, '1', '-1'])
    .withMessage('value must be 1 (upvote) or -1 (downvote)'),
];

const reorderValidator = [
  body('itemId').notEmpty().withMessage('itemId is required for queue reordering'),
  body('newPosition')
    .optional()
    .isInt({ min: 0 })
    .withMessage('newPosition must be a non-negative integer'),
  body('isPinned').optional().isBoolean().withMessage('isPinned must be a boolean'),
  body('pin').optional().isBoolean().withMessage('pin must be a boolean'),
  body('skip').optional().isBoolean().withMessage('skip must be a boolean'),
];

const roleUpdateValidator = [
  body('targetUserId')
    .notEmpty()
    .withMessage('targetUserId is required')
    .isMongoId()
    .withMessage('targetUserId must be a valid Mongo ID'),
  body('newRole')
    .notEmpty()
    .withMessage('newRole is required')
    .isIn(['co-host', 'listener'])
    .withMessage('newRole must be either co-host or listener'),
];

const transferHostValidator = [
  body('newHostId')
    .notEmpty()
    .withMessage('newHostId is required')
    .isMongoId()
    .withMessage('newHostId must be a valid Mongo ID'),
];

module.exports = {
  createRoomValidator,
  updateRoomValidator,
  joinRoomValidator,
  playbackValidator,
  queueValidator,
  importPlaylistValidator,
  saveRoomHistoryValidator,
  queuePaginationValidator,
  voteValidator,
  reorderValidator,
  roleUpdateValidator,
  transferHostValidator,
};
