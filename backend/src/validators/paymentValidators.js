const { body, param, query } = require('express-validator');

const roomIdParam = param('roomId')
  .custom((value) => /^[a-f\d]{24}$/i.test(value) || /^JAM-[a-z\d]{6}$/i.test(value))
  .withMessage('roomId must be a room ID or room code');

const tipOrderValidator = [
  roomIdParam,
  body('amount')
    .isInt({ min: 1, max: 100000000 })
    .withMessage('amount must be an integer number of paise'),
  body('currency').optional().isIn(['INR', 'inr']).withMessage('currency must be INR'),
  body('message').optional().trim().isLength({ max: 280 }),
];

const verifyTipValidator = [
  body('tipId').isMongoId().withMessage('tipId must be a valid ID'),
  body('providerOrderId').trim().notEmpty().withMessage('providerOrderId is required'),
  body('paymentId').trim().notEmpty().withMessage('paymentId is required'),
  body('signature')
    .matches(/^[a-f\d]{64}$/i)
    .withMessage('signature must be a valid payment signature'),
];

const tipHistoryValidator = [
  query('direction').optional().isIn(['sent', 'received', 'all']),
  query('status').optional().isIn(['pending', 'succeeded', 'failed', 'refunded']),
  query('roomId').optional().isMongoId(),
  query('currency').optional().isLength({ min: 3, max: 3 }),
  query('page').optional().isInt({ min: 1 }),
  query('limit').optional().isInt({ min: 1, max: 100 }),
  query('sort').optional().isIn(['createdAt', '-createdAt', 'amount', '-amount']),
];

const payoutValidator = [
  body('amount')
    .isInt({ min: 1, max: 1000000000 })
    .withMessage('amount must be an integer number of paise'),
];

const payoutHistoryValidator = [
  query('page').optional().isInt({ min: 1 }),
  query('limit').optional().isInt({ min: 1, max: 100 }),
];

module.exports = {
  tipOrderValidator,
  verifyTipValidator,
  tipHistoryValidator,
  payoutValidator,
  payoutHistoryValidator,
};
