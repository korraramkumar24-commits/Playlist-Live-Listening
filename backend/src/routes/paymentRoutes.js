const express = require('express');
const paymentController = require('../controllers/paymentController');
const { protect, requireRoomRole } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { paymentLimiter } = require('../middleware/rateLimiter');
const {
  tipOrderValidator,
  verifyTipValidator,
  tipHistoryValidator,
  payoutValidator,
  payoutHistoryValidator,
} = require('../validators/paymentValidators');

const router = express.Router();

router.use(paymentLimiter);

router.post(
  '/rooms/:roomId/tips/order',
  protect,
  validate(tipOrderValidator),
  requireRoomRole('host', 'co-host', 'listener'),
  paymentController.createTipOrder
);
router.post(
  '/tips/verify',
  protect,
  validate(verifyTipValidator),
  paymentController.verifyTipPayment
);
router.post('/webhooks/payments', paymentController.paymentWebhook);
router.get('/tips/history', protect, validate(tipHistoryValidator), paymentController.tipHistory);
router.get('/creators/earnings', protect, paymentController.creatorEarnings);
router.post(
  '/creators/payouts',
  protect,
  validate(payoutValidator),
  paymentController.requestPayout
);
router.get(
  '/creators/payouts',
  protect,
  validate(payoutHistoryValidator),
  paymentController.payoutHistory
);

module.exports = router;
