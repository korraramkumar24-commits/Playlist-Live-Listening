const mongoose = require('mongoose');
const env = require('../config/env');
const Tip = require('../models/Tip');
const Payout = require('../models/Payout');
const Room = require('../models/Room');
const RoomParticipant = require('../models/RoomParticipant');
const ChatMessage = require('../models/ChatMessage');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const { getPaginationOptions, formatPaginationMeta } = require('../utils/pagination');
const { safeBroadcastToRoom } = require('./roomService');
const { getPaymentProvider } = require('./payments');

const paymentProvider = () => getPaymentProvider();
const stripHtml = (value) =>
  value
    .replace(/<\s*(script|style)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<[^>]*>?/gm, '')
    .trim();

const findRoom = async (roomId) => {
  const room = String(roomId).startsWith('JAM-')
    ? await Room.findOne({
        $or: [{ code: roomId.toUpperCase() }, { inviteCode: roomId.toUpperCase() }],
      })
    : await Room.findById(roomId);
  if (!room || !room.isActive) throw ApiError.notFound('Active room not found.');
  return room;
};

const createTipOrder = async (roomId, body, sender) => {
  const amount = Number(body.amount);
  if (amount < env.TIP_MIN_AMOUNT_PAISE || amount > env.TIP_MAX_AMOUNT_PAISE) {
    throw ApiError.badRequest(
      `Tip amount must be between ${env.TIP_MIN_AMOUNT_PAISE} and ${env.TIP_MAX_AMOUNT_PAISE} paise.`
    );
  }
  const currency = (body.currency || 'INR').toUpperCase();
  if (currency !== 'INR') throw ApiError.badRequest('Razorpay tips currently support INR only.');
  const room = await findRoom(roomId);
  if (room.host.toString() === sender._id.toString()) {
    throw ApiError.badRequest('You cannot tip yourself as the room host.');
  }
  const participant = await RoomParticipant.exists({
    room: room._id,
    user: sender._id,
    isActive: true,
  });
  if (!participant) throw ApiError.forbidden('Join the room before sending a tip.');

  const tip = await Tip.create({
    sender: sender._id,
    recipient: room.host,
    room: room._id,
    amount,
    currency,
    message: stripHtml(body.message || ''),
    provider: 'razorpay',
    status: 'pending',
  });
  try {
    const order = await paymentProvider().createOrder({
      amount: tip.amount,
      currency: tip.currency,
      receipt: `tip_${tip._id.toString()}`,
      notes: { tipId: tip._id.toString(), roomId: room._id.toString() },
    });
    if (
      !order.id ||
      Number(order.amount) !== tip.amount ||
      String(order.currency).toUpperCase() !== tip.currency
    ) {
      throw new ApiError(502, 'Payment provider returned an order that does not match the tip.');
    }
    tip.providerOrderId = order.id;
    await tip.save();
    return {
      tip: { id: tip._id, amount: tip.amount, currency: tip.currency, status: tip.status },
      order: {
        id: order.id,
        amount: order.amount,
        currency: order.currency,
        keyId: env.RAZORPAY_KEY_ID,
      },
    };
  } catch (error) {
    tip.status = 'failed';
    await tip.save();
    throw error;
  }
};

const completeTip = async (tip, paymentId, providerPayment) => {
  if (
    providerPayment.order_id !== tip.providerOrderId ||
    Number(providerPayment.amount) !== tip.amount ||
    String(providerPayment.currency).toUpperCase() !== tip.currency ||
    providerPayment.status !== 'captured'
  ) {
    throw ApiError.badRequest('Payment details do not match the pending tip.');
  }

  const platformFee = Math.round((tip.amount * env.PLATFORM_FEE_PERCENT) / 100);
  const netAmount = tip.amount - platformFee;
  const updatedTip = await Tip.findOneAndUpdate(
    { _id: tip._id, status: 'pending' },
    {
      $set: {
        status: 'succeeded',
        paymentIntentId: paymentId,
        providerPaymentId: paymentId,
        platformFee,
        netAmount,
      },
    },
    { new: true }
  );
  if (!updatedTip) {
    const existing = await Tip.findById(tip._id);
    if (existing?.status === 'succeeded' && existing.providerPaymentId === paymentId) {
      return { tip: existing, alreadyProcessed: true };
    }
    throw ApiError.conflict('Tip payment has already been processed.');
  }

  await User.updateOne(
    { _id: updatedTip.recipient },
    { $inc: { availableEarningsPaise: netAmount } }
  );
  const [room, populatedTip] = await Promise.all([
    Room.findById(updatedTip.room).select('_id code title name'),
    Tip.findById(updatedTip._id)
      .populate('sender', 'name username avatar')
      .populate('recipient', 'name username')
      .select('sender recipient room amount currency message status createdAt')
      .lean(),
  ]);
  if (room) {
    const amountLabel = `${updatedTip.currency} ${(updatedTip.amount / 100).toFixed(2)}`;
    const chatMessage = await ChatMessage.create({
      room: room._id,
      user: null,
      type: 'system',
      content: `${stripHtml(populatedTip.sender.name)} tipped ${amountLabel}${updatedTip.message ? `: ${updatedTip.message}` : ''}`,
      metadata: {
        kind: 'tip',
        tipId: updatedTip._id,
        amount: updatedTip.amount,
        currency: updatedTip.currency,
      },
    });
    safeBroadcastToRoom(room, 'chat:message', chatMessage.toObject());
    safeBroadcastToRoom(room, 'chat:new_message', chatMessage.toObject());
    safeBroadcastToRoom(room, 'tip:received', {
      tip: {
        id: populatedTip._id,
        amount: populatedTip.amount,
        currency: populatedTip.currency,
        message: populatedTip.message,
        createdAt: populatedTip.createdAt,
      },
      roomId: room._id,
      sender: populatedTip.sender,
      recipient: populatedTip.recipient,
    });
    const leaderboard = await Tip.aggregate([
      { $match: { room: room._id, status: 'succeeded' } },
      {
        $group: {
          _id: '$sender',
          totalAmount: { $sum: '$amount' },
          tipCount: { $sum: 1 },
        },
      },
      { $sort: { totalAmount: -1, tipCount: -1 } },
      { $limit: 10 },
      {
        $lookup: {
          from: User.collection.name,
          localField: '_id',
          foreignField: '_id',
          pipeline: [{ $project: { name: 1, username: 1, avatar: 1 } }],
          as: 'sender',
        },
      },
      { $unwind: '$sender' },
      { $project: { _id: 0, sender: 1, totalAmount: 1, tipCount: 1 } },
    ]);
    safeBroadcastToRoom(room, 'tip:leaderboard', { roomId: room._id, leaderboard });
  }
  return { tip: updatedTip, alreadyProcessed: false };
};

const verifyTipPayment = async (body, user) => {
  const tip = await Tip.findOne({ _id: body.tipId, sender: user._id, provider: 'razorpay' });
  if (!tip) throw ApiError.notFound('Tip order not found.');
  if (tip.status === 'succeeded' && tip.providerPaymentId === body.paymentId) {
    return { tip, alreadyProcessed: true };
  }
  if (tip.status !== 'pending') throw ApiError.conflict('Tip is not awaiting payment.');
  if (body.providerOrderId !== tip.providerOrderId) {
    throw ApiError.badRequest('Payment order does not match the tip order.');
  }
  const provider = paymentProvider();
  if (
    !provider.verifyPaymentSignature({
      orderId: tip.providerOrderId,
      paymentId: body.paymentId,
      signature: body.signature,
    })
  ) {
    throw ApiError.badRequest('Payment signature is invalid.');
  }
  const payment = await provider.fetchPayment(body.paymentId);
  return completeTip(tip, body.paymentId, payment);
};

const processWebhook = async (rawBody, signature) => {
  const provider = paymentProvider();
  if (!provider.verifyWebhookSignature(rawBody, signature)) {
    throw ApiError.badRequest('Payment webhook signature is invalid.');
  }
  let event;
  try {
    event = JSON.parse(rawBody.toString('utf8'));
  } catch (_error) {
    throw ApiError.badRequest('Payment webhook body must be valid JSON.');
  }
  if (event.event !== 'payment.captured') return { received: true, processed: false };
  const payment = event.payload?.payment?.entity;
  if (!payment?.order_id || !payment.id) {
    throw ApiError.badRequest('Payment webhook does not contain a captured payment.');
  }
  const tip = await Tip.findOne({ providerOrderId: payment.order_id, provider: 'razorpay' });
  if (!tip) return { received: true, processed: false };
  if (tip.status === 'succeeded' && tip.providerPaymentId === payment.id) {
    return { received: true, processed: false, duplicate: true };
  }
  const result = await completeTip(tip, payment.id, payment);
  return { received: true, processed: !result.alreadyProcessed };
};

const getTipHistory = async (query, user) => {
  const { page, limit, skip, sort } = getPaginationOptions(query, {
    defaultLimit: 20,
    maxLimit: 100,
  });
  const filter = {};
  if (query.direction === 'sent') filter.sender = user._id;
  else if (query.direction === 'received') filter.recipient = user._id;
  else filter.$or = [{ sender: user._id }, { recipient: user._id }];
  if (query.status) filter.status = query.status;
  if (query.roomId) {
    if (!mongoose.isValidObjectId(query.roomId)) throw ApiError.badRequest('roomId is invalid.');
    filter.room = query.roomId;
  }
  if (query.currency) filter.currency = query.currency.toUpperCase();
  const [tips, totalCount] = await Promise.all([
    Tip.find(filter)
      .select('-paymentIntentId -providerOrderId -providerPaymentId')
      .populate('sender', 'name username avatar')
      .populate('recipient', 'name username avatar')
      .populate('room', 'title name code')
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .lean(),
    Tip.countDocuments(filter),
  ]);
  return { tips, meta: formatPaginationMeta(totalCount, page, limit) };
};

const getCreatorEarnings = async (user) => {
  const [totalResults = [], perRoom, perDay] = await Promise.all([
    Tip.aggregate([
      { $match: { recipient: user._id, status: 'succeeded' } },
      {
        $group: {
          _id: null,
          total: { $sum: '$amount' },
          platformFee: { $sum: '$platformFee' },
          net: { $sum: '$netAmount' },
          tipCount: { $sum: 1 },
        },
      },
    ]),
    Tip.aggregate([
      { $match: { recipient: user._id, status: 'succeeded' } },
      {
        $group: {
          _id: '$room',
          total: { $sum: '$amount' },
          platformFee: { $sum: '$platformFee' },
          net: { $sum: '$netAmount' },
          tipCount: { $sum: 1 },
        },
      },
      { $sort: { total: -1 } },
      {
        $lookup: {
          from: Room.collection.name,
          localField: '_id',
          foreignField: '_id',
          pipeline: [{ $project: { title: 1, name: 1 } }],
          as: 'room',
        },
      },
      { $unwind: { path: '$room', preserveNullAndEmptyArrays: true } },
    ]),
    Tip.aggregate([
      { $match: { recipient: user._id, status: 'succeeded' } },
      {
        $group: {
          _id: {
            $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'UTC' },
          },
          total: { $sum: '$amount' },
          platformFee: { $sum: '$platformFee' },
          net: { $sum: '$netAmount' },
          tipCount: { $sum: 1 },
        },
      },
      { $sort: { _id: -1 } },
      { $limit: 366 },
    ]),
  ]);
  const totals = totalResults[0] || {};
  const account = await User.findById(user._id).select('+availableEarningsPaise').lean();
  return {
    currency: 'INR',
    platformFeePercent: env.PLATFORM_FEE_PERCENT,
    total: totals.total || 0,
    platformFee: totals.platformFee || 0,
    net: totals.net || 0,
    tipCount: totals.tipCount || 0,
    availableBalance: account?.availableEarningsPaise || 0,
    perRoom,
    perDay,
  };
};

const requestPayout = async (body, user) => {
  const amount = Number(body.amount);
  if (!Number.isSafeInteger(amount) || amount < env.PAYOUT_MIN_AMOUNT_PAISE) {
    throw ApiError.badRequest(
      `Payout amount must be an integer of at least ${env.PAYOUT_MIN_AMOUNT_PAISE} paise.`
    );
  }
  const account = await User.findOneAndUpdate(
    { _id: user._id, availableEarningsPaise: { $gte: amount } },
    { $inc: { availableEarningsPaise: -amount } },
    { new: true }
  );
  if (!account) {
    throw ApiError.badRequest('Insufficient available tip earnings for this payout.');
  }
  try {
    const payout = await Payout.create({
      user: user._id,
      amount,
      currency: 'INR',
      provider: 'razorpay',
      status: 'pending',
    });
    return payout;
  } catch (error) {
    await User.updateOne({ _id: user._id }, { $inc: { availableEarningsPaise: amount } });
    throw error;
  }
};

const getPayoutHistory = async (query, user) => {
  const { page, limit, skip } = getPaginationOptions(query, { defaultLimit: 20, maxLimit: 100 });
  const [payouts, totalCount] = await Promise.all([
    Payout.find({ user: user._id }).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Payout.countDocuments({ user: user._id }),
  ]);
  return { payouts, meta: formatPaginationMeta(totalCount, page, limit) };
};

module.exports = {
  createTipOrder,
  verifyTipPayment,
  processWebhook,
  getTipHistory,
  getCreatorEarnings,
  requestPayout,
  getPayoutHistory,
};
