const paymentService = require('../services/paymentService');
const ApiResponse = require('../utils/ApiResponse');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');

const createTipOrder = asyncHandler(async (req, res) => {
  const result = await paymentService.createTipOrder(req.params.roomId, req.body, req.user);
  return ApiResponse.created(res, 'Tip payment order created successfully', result);
});

const verifyTipPayment = asyncHandler(async (req, res) => {
  const result = await paymentService.verifyTipPayment(req.body, req.user);
  return ApiResponse.success(
    res,
    result.alreadyProcessed
      ? 'Tip payment was already verified'
      : 'Tip payment verified successfully',
    { tip: result.tip, alreadyProcessed: result.alreadyProcessed }
  );
});

const paymentWebhook = asyncHandler(async (req, res) => {
  if (!req.rawBody) throw ApiError.badRequest('Payment webhook requires a JSON request body.');
  const result = await paymentService.processWebhook(req.rawBody, req.get('x-razorpay-signature'));
  return ApiResponse.success(res, 'Payment webhook processed', result);
});

const tipHistory = asyncHandler(async (req, res) => {
  const { tips, meta } = await paymentService.getTipHistory(req.query, req.user);
  return ApiResponse.success(res, 'Tip history retrieved successfully', { tips }, meta);
});

const creatorEarnings = asyncHandler(async (req, res) => {
  const earnings = await paymentService.getCreatorEarnings(req.user);
  return ApiResponse.success(res, 'Creator earnings retrieved successfully', earnings);
});

const requestPayout = asyncHandler(async (req, res) => {
  const payout = await paymentService.requestPayout(req.body, req.user);
  return ApiResponse.created(res, 'Payout request submitted successfully', { payout });
});

const payoutHistory = asyncHandler(async (req, res) => {
  const { payouts, meta } = await paymentService.getPayoutHistory(req.query, req.user);
  return ApiResponse.success(res, 'Payout history retrieved successfully', { payouts }, meta);
});

module.exports = {
  createTipOrder,
  verifyTipPayment,
  paymentWebhook,
  tipHistory,
  creatorEarnings,
  requestPayout,
  payoutHistory,
};
