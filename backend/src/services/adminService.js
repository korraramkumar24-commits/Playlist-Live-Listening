const mongoose = require('mongoose');
const User = require('../models/User');
const RefreshToken = require('../models/RefreshToken');
const Room = require('../models/Room');
const RoomParticipant = require('../models/RoomParticipant');
const Tip = require('../models/Tip');
const Report = require('../models/Report');
const Payout = require('../models/Payout');
const AuditLog = require('../models/AuditLog');
const ApiError = require('../utils/ApiError');
const { getPaginationOptions, formatPaginationMeta } = require('../utils/pagination');
const roomService = require('./roomService');

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const writeAuditLog = (actor, req, action, entityType, entityId, details) =>
  AuditLog.create({
    actor: actor._id,
    action,
    entityType,
    entityId: String(entityId),
    ipAddress: req.ip || '',
    userAgent: req.get('user-agent') || '',
    details,
  });

const getUsers = async (query) => {
  const { page, limit, skip } = getPaginationOptions(query, { defaultLimit: 20, maxLimit: 100 });
  const filter = {};
  if (query.role) filter.role = query.role;
  if (query.status) filter.status = query.status;
  if (query.q) {
    const search = new RegExp(escapeRegex(query.q.trim()), 'i');
    filter.$or = [{ name: search }, { username: search }, { email: search }];
  }
  const [users, totalCount] = await Promise.all([
    User.find(filter)
      .select('name username email role status avatar createdAt updatedAt')
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    User.countDocuments(filter),
  ]);
  return { users, meta: formatPaginationMeta(totalCount, page, limit) };
};

const updateUser = async (userId, body, actor, req) => {
  if (!mongoose.isValidObjectId(userId)) throw ApiError.badRequest('User ID is invalid.');
  const target = await User.findById(userId).select('name username email role status');
  if (!target) throw ApiError.notFound('User not found.');
  if (target._id.equals(actor._id)) {
    throw ApiError.badRequest('Administrators cannot change their own role or account status.');
  }

  const nextRole = body.role || target.role;
  const nextStatus = body.status || target.status;
  const removingActiveAdmin =
    target.role === 'admin' &&
    target.status === 'active' &&
    (nextRole !== 'admin' || nextStatus !== 'active');
  if (removingActiveAdmin) {
    const activeAdminCount = await User.countDocuments({ role: 'admin', status: 'active' });
    if (activeAdminCount <= 1) {
      throw ApiError.badRequest('The last active administrator cannot be demoted or disabled.');
    }
  }

  const previous = { role: target.role, status: target.status };
  target.role = nextRole;
  target.status = nextStatus;
  await target.save();

  if (nextStatus === 'suspended' || nextStatus === 'banned') {
    await Promise.all([
      RefreshToken.updateMany({ user: target._id, revokedAt: null }, { revokedAt: new Date() }),
      User.updateOne({ _id: target._id }, { $unset: { refreshToken: 1 } }),
    ]);
  }

  await writeAuditLog(actor, req, 'admin.user.updated', 'User', target._id, {
    reason: body.reason,
    before: previous,
    after: { role: target.role, status: target.status },
  });

  return {
    user: {
      _id: target._id,
      name: target.name,
      username: target.username,
      email: target.email,
      role: target.role,
      status: target.status,
    },
    tokensRevoked: nextStatus === 'suspended' || nextStatus === 'banned',
  };
};

const getRooms = async (query) => {
  const { page, limit, skip } = getPaginationOptions(query, { defaultLimit: 20, maxLimit: 100 });
  const filter = {};
  if (query.active !== undefined) filter.isActive = query.active === 'true';
  if (query.q) {
    const search = new RegExp(escapeRegex(query.q.trim()), 'i');
    filter.$or = [{ title: search }, { name: search }, { code: search }, { inviteCode: search }];
  }
  const [rooms, totalCount] = await Promise.all([
    Room.find(filter)
      .select('title name code host isActive isPublic type createdAt closedAt')
      .populate('host', 'name username')
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Room.countDocuments(filter),
  ]);
  return { rooms, meta: formatPaginationMeta(totalCount, page, limit) };
};

const closeRoom = async (roomId, actor, req) => {
  if (!mongoose.isValidObjectId(roomId)) throw ApiError.badRequest('Room ID is invalid.');
  const result = await roomService.closeRoom(roomId, actor);
  await writeAuditLog(actor, req, 'admin.room.force_closed', 'Room', roomId, {
    reason: req.body.reason,
  });
  return result;
};

const getStats = async () => {
  const [userStats, liveRooms, listenerStats, tipStats, reportsOpen] = await Promise.all([
    User.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    Room.countDocuments({ isActive: true }),
    RoomParticipant.aggregate([
      { $match: { isActive: true } },
      {
        $lookup: {
          from: Room.collection.name,
          localField: 'room',
          foreignField: '_id',
          as: 'room',
        },
      },
      { $unwind: '$room' },
      { $match: { 'room.isActive': true } },
      { $group: { _id: '$user' } },
      { $count: 'count' },
    ]),
    Tip.aggregate([
      { $match: { status: 'succeeded' } },
      {
        $group: {
          _id: null,
          volume: { $sum: '$amount' },
          count: { $sum: 1 },
        },
      },
    ]),
    Report.countDocuments({ status: { $in: ['pending', 'reviewed'] } }),
  ]);
  const usersByStatus = Object.fromEntries(userStats.map(({ _id, count }) => [_id, count]));
  return {
    users: {
      total: Object.values(usersByStatus).reduce((sum, count) => sum + count, 0),
      byStatus: usersByStatus,
    },
    liveRooms,
    listenersNow: listenerStats[0]?.count || 0,
    tips: {
      volumePaise: tipStats[0]?.volume || 0,
      successfulCount: tipStats[0]?.count || 0,
    },
    reportsOpen,
    asOf: new Date(),
  };
};

const getReports = async (query) => {
  const { page, limit, skip } = getPaginationOptions(query, { defaultLimit: 20, maxLimit: 100 });
  const filter = {};
  if (query.status) filter.status = query.status;
  if (query.targetType) filter.targetType = query.targetType;
  const [reports, totalCount] = await Promise.all([
    Report.find(filter)
      .populate('reporter', 'name username')
      .populate('reportedUser', 'name username')
      .populate('room', 'title code')
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Report.countDocuments(filter),
  ]);
  return { reports, meta: formatPaginationMeta(totalCount, page, limit) };
};

const resolveReport = async (reportId, body, actor, req) => {
  if (!mongoose.isValidObjectId(reportId)) throw ApiError.badRequest('Report ID is invalid.');
  const report = await Report.findById(reportId);
  if (!report) throw ApiError.notFound('Report not found.');
  if (!['pending', 'reviewed'].includes(report.status)) {
    throw ApiError.badRequest('Only open reports can be resolved.');
  }
  report.status = body.status;
  report.actionTaken = body.actionTaken || '';
  report.resolutionNotes = body.reason;
  report.reviewedBy = actor._id;
  report.resolvedAt = new Date();
  await report.save();
  await writeAuditLog(actor, req, `admin.report.${body.status}`, 'Moderation', report._id, {
    status: report.status,
    reason: body.reason,
    actionTaken: report.actionTaken,
  });
  return report;
};

const getPayouts = async (query) => {
  const { page, limit, skip } = getPaginationOptions(query, { defaultLimit: 20, maxLimit: 100 });
  const filter = {};
  if (query.status) filter.status = query.status;
  if (query.userId) filter.user = query.userId;
  const [payouts, totalCount] = await Promise.all([
    Payout.find(filter)
      .populate('user', 'name username email')
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Payout.countDocuments(filter),
  ]);
  return { payouts, meta: formatPaginationMeta(totalCount, page, limit) };
};

const decidePayout = async (payoutId, body, actor, req) => {
  if (!mongoose.isValidObjectId(payoutId)) throw ApiError.badRequest('Payout ID is invalid.');
  const payout = await Payout.findOneAndUpdate(
    { _id: payoutId, status: 'pending' },
    {
      $set: {
        status: body.decision,
        failureReason: body.decision === 'rejected' ? body.reason : '',
        adminReason: body.reason,
        processedBy: actor._id,
        processedAt: new Date(),
      },
    },
    { new: true }
  );
  if (!payout) {
    const exists = await Payout.exists({ _id: payoutId });
    if (!exists) throw ApiError.notFound('Payout not found.');
    throw ApiError.badRequest('Only pending payouts can be approved or rejected.');
  }

  if (body.decision === 'rejected') {
    await User.updateOne({ _id: payout.user }, { $inc: { availableEarningsPaise: payout.amount } });
  }
  await writeAuditLog(actor, req, `admin.payout.${body.decision}`, 'Payment', payout._id, {
    userId: payout.user,
    amount: payout.amount,
    reason: body.reason,
  });
  return payout;
};

const getAuditLogs = async (query) => {
  const { page, limit, skip } = getPaginationOptions(query, { defaultLimit: 50, maxLimit: 100 });
  const filter = {};
  if (query.action) filter.action = query.action;
  if (query.entityType) filter.entityType = query.entityType;
  if (query.actorId) filter.actor = query.actorId;
  const [logs, totalCount] = await Promise.all([
    AuditLog.find(filter)
      .populate('actor', 'name username')
      .sort({ timestamp: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    AuditLog.countDocuments(filter),
  ]);
  return { logs, meta: formatPaginationMeta(totalCount, page, limit) };
};

module.exports = {
  getUsers,
  updateUser,
  getRooms,
  closeRoom,
  getStats,
  getReports,
  resolveReport,
  getPayouts,
  decidePayout,
  getAuditLogs,
};
