const { body, param, query } = require('express-validator');

const roomParam = param('roomId')
  .custom((value) => /^[a-f\d]{24}$/i.test(value) || /^JAM-[a-z\d]{6}$/i.test(value))
  .withMessage('roomId must be a room ID or room code');

const kickValidator = [
  roomParam,
  body('userId').isMongoId().withMessage('userId must be a valid user ID'),
  body('reason')
    .trim()
    .notEmpty()
    .isLength({ max: 500 })
    .withMessage('reason is required (max 500 characters)'),
];

const muteValidator = [
  roomParam,
  body('userId').isMongoId().withMessage('userId must be a valid user ID'),
  body('unmute').optional().isBoolean().withMessage('unmute must be a boolean').toBoolean(),
  body('durationMin')
    .if((value, { req }) => req.body.unmute !== true && req.body.unmute !== 'true')
    .isInt({ min: 1, max: 10080 })
    .withMessage('durationMin must be between 1 and 10080 minutes'),
];

const banValidator = [
  roomParam,
  body('userId').isMongoId().withMessage('userId must be a valid user ID'),
  body('unban').optional().isBoolean().withMessage('unban must be a boolean').toBoolean(),
  body('reason')
    .if((value, { req }) => req.body.unban !== true && req.body.unban !== 'true')
    .trim()
    .notEmpty()
    .isLength({ max: 500 })
    .withMessage('reason is required (max 500 characters)'),
];

const reportValidator = [
  roomParam,
  body('targetType').isIn(['user', 'message', 'room']).withMessage('targetType is invalid'),
  body('targetId').isMongoId().withMessage('targetId must be a valid object ID'),
  body('reason')
    .trim()
    .notEmpty()
    .isLength({ max: 200 })
    .withMessage('reason is required (max 200 characters)'),
  body('details').optional().trim().isLength({ max: 2000 }),
];

const reportListValidator = [
  roomParam,
  query('status').optional().isIn(['pending', 'reviewed', 'resolved', 'dismissed']),
  query('page').optional().isInt({ min: 1 }),
  query('limit').optional().isInt({ min: 1, max: 100 }),
];

const reportResolutionValidator = [
  roomParam,
  param('reportId').isMongoId().withMessage('reportId must be a valid report ID'),
  body('actionTaken').optional().trim().isLength({ max: 500 }),
  body('escalateToAdmin').optional().isBoolean().toBoolean(),
  body('status').optional().isIn(['resolved', 'dismissed']),
];

const participantRoleValidator = [
  roomParam,
  param('userId').isMongoId().withMessage('userId must be a valid user ID'),
  body('role').isIn(['co-host', 'listener']).withMessage('role must be co-host or listener'),
];

module.exports = {
  kickValidator,
  muteValidator,
  banValidator,
  reportValidator,
  reportListValidator,
  reportResolutionValidator,
  participantRoleValidator,
};
