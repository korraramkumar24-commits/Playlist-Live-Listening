const { body, param, query } = require('express-validator');

const pagination = [
  query('page').optional().isInt({ min: 1 }).withMessage('page must be positive'),
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('limit must be 1 to 100'),
];

const usersListValidator = [
  ...pagination,
  query('q').optional().trim().isLength({ min: 1, max: 100 }),
  query('role').optional().isIn(['user', 'admin']),
  query('status').optional().isIn(['active', 'suspended', 'banned']),
];

const userIdValidator = [param('id').isMongoId().withMessage('id must be a valid user ID')];

const updateUserValidator = [
  ...userIdValidator,
  body('role').optional().isIn(['user', 'admin']).withMessage('role must be user or admin'),
  body('status')
    .optional()
    .isIn(['active', 'suspended', 'banned'])
    .withMessage('status must be active, suspended, or banned'),
  body('reason')
    .trim()
    .isLength({ min: 3, max: 500 })
    .withMessage('reason must be 3 to 500 characters'),
  body().custom((_body, { req }) => {
    if (!req.body.role && !req.body.status) throw new Error('Provide role or status to update.');
    return true;
  }),
];

const roomsListValidator = [
  ...pagination,
  query('q').optional().trim().isLength({ min: 1, max: 100 }),
  query('active').optional().isBoolean().withMessage('active must be true or false'),
];

const roomIdValidator = [
  param('id').isMongoId().withMessage('id must be a valid room ID'),
  body('reason').optional().trim().isLength({ min: 3, max: 500 }),
];

const reportsListValidator = [
  ...pagination,
  query('status').optional().isIn(['pending', 'reviewed', 'resolved', 'dismissed']),
  query('targetType').optional().isIn(['user', 'message', 'room']),
];

const resolveReportValidator = [
  param('id').isMongoId().withMessage('id must be a valid report ID'),
  body('status')
    .isIn(['resolved', 'dismissed'])
    .withMessage('status must be resolved or dismissed'),
  body('reason')
    .trim()
    .isLength({ min: 3, max: 1000 })
    .withMessage('reason must be 3 to 1000 characters'),
  body('actionTaken').optional().trim().isLength({ max: 500 }),
];

const payoutsListValidator = [
  ...pagination,
  query('status')
    .optional()
    .isIn(['pending', 'approved', 'rejected', 'processing', 'paid', 'failed']),
  query('userId').optional().isMongoId().withMessage('userId must be a valid user ID'),
];

const payoutDecisionValidator = [
  param('id').isMongoId().withMessage('id must be a valid payout ID'),
  body('decision')
    .isIn(['approved', 'rejected'])
    .withMessage('decision must be approved or rejected'),
  body('reason')
    .trim()
    .isLength({ min: 3, max: 500 })
    .withMessage('reason must be 3 to 500 characters'),
];

const auditLogsValidator = [
  ...pagination,
  query('action').optional().trim().isLength({ min: 1, max: 100 }),
  query('entityType')
    .optional()
    .isIn(['User', 'Room', 'Playlist', 'Track', 'Payment', 'Security', 'Moderation']),
  query('actorId').optional().isMongoId().withMessage('actorId must be a valid user ID'),
];

module.exports = {
  usersListValidator,
  updateUserValidator,
  roomsListValidator,
  roomIdValidator,
  reportsListValidator,
  resolveReportValidator,
  payoutsListValidator,
  payoutDecisionValidator,
  auditLogsValidator,
};
