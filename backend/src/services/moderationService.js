const mongoose = require('mongoose');
const Room = require('../models/Room');
const RoomParticipant = require('../models/RoomParticipant');
const Ban = require('../models/Ban');
const Report = require('../models/Report');
const ChatMessage = require('../models/ChatMessage');
const User = require('../models/User');
const AuditLog = require('../models/AuditLog');
const ApiError = require('../utils/ApiError');
const { getPaginationOptions, formatPaginationMeta } = require('../utils/pagination');
const { safeBroadcastToRoom, leaveRoom } = require('./roomService');

const findRoom = async (roomId) => {
  const query = String(roomId).startsWith('JAM-')
    ? {
        $or: [{ code: String(roomId).toUpperCase() }, { inviteCode: String(roomId).toUpperCase() }],
      }
    : { _id: roomId };
  const room = await Room.findOne(query);
  if (!room) throw ApiError.notFound('Room not found.');
  return room;
};

const roomRoleFor = async (room, userId) => {
  if (room.host.toString() === userId.toString()) return 'host';
  const participant = await RoomParticipant.findOne({
    room: room._id,
    user: userId,
    isActive: true,
  });
  return participant?.role || null;
};

const authorizeModerator = async (room, actor) => {
  if (actor.role === 'admin') return 'admin';
  const role = await roomRoleFor(room, actor._id);
  if (!['host', 'co-host'].includes(role)) {
    throw ApiError.forbidden('Only the room host, co-host, or an admin can moderate this room.');
  }
  return role;
};

const authorizeTarget = async (room, actor, moderatorRole, targetUserId) => {
  if (!mongoose.isValidObjectId(targetUserId)) {
    throw ApiError.badRequest('userId must be a valid user ID.');
  }
  const target = await User.findById(targetUserId).select('role name username');
  if (!target) throw ApiError.notFound('Target user not found.');
  if (target._id.equals(actor._id)) {
    throw ApiError.badRequest('You cannot moderate yourself.');
  }
  if (moderatorRole !== 'admin') {
    if (target.role === 'admin') {
      throw ApiError.forbidden('Room moderators cannot moderate platform administrators.');
    }
    const targetRole = await roomRoleFor(room, target._id);
    if (targetRole === 'host' || (moderatorRole === 'co-host' && targetRole === 'co-host')) {
      throw ApiError.forbidden(
        'You cannot moderate a participant with equal or higher room privileges.'
      );
    }
  }
  return target;
};

const audit = (room, actor, action, details) =>
  AuditLog.create({
    actor: actor._id,
    action,
    entityType: 'Moderation',
    entityId: room._id.toString(),
    details: { roomId: room._id, ...details },
  });

const disconnectTargetSockets = async (room, targetId) => {
  try {
    const { getIO } = require('../config/socket');
    const io = getIO();
    const sockets = await io.in(`room:${room._id}`).fetchSockets();
    await Promise.all(
      sockets
        .filter((socket) => socket.data.userId === targetId.toString())
        .map((socket) => socket.disconnect(true))
    );
  } catch (error) {
    if (!/Socket\.io has not been initialized/.test(error.message)) throw error;
  }
};

const removeFromRoom = async (room, target) => {
  await leaveRoom(room._id, target._id);
};

const kick = async (roomId, body, actor) => {
  const room = await findRoom(roomId);
  const moderatorRole = await authorizeModerator(room, actor);
  const target = await authorizeTarget(room, actor, moderatorRole, body.userId);
  if (!(await roomRoleFor(room, target._id))) {
    throw ApiError.notFound('Target user is not an active participant in this room.');
  }
  const payload = {
    roomId: room._id,
    userId: target._id,
    reason: body.reason,
    kickedBy: actor._id,
  };
  safeBroadcastToRoom(room, 'moderation:kicked', payload);
  await removeFromRoom(room, target);
  await disconnectTargetSockets(room, target._id);
  await audit(room, actor, 'room.kicked', { targetUserId: target._id, reason: body.reason });
  return { userId: target._id, kicked: true };
};

const mute = async (roomId, body, actor) => {
  const room = await findRoom(roomId);
  const moderatorRole = await authorizeModerator(room, actor);
  const target = await authorizeTarget(room, actor, moderatorRole, body.userId);
  const participant = await RoomParticipant.findOne({
    room: room._id,
    user: target._id,
    isActive: true,
  });
  if (!participant)
    throw ApiError.notFound('Target user is not an active participant in this room.');

  const isMuted = !body.unmute;
  const mutedUntil = isMuted ? new Date(Date.now() + Number(body.durationMin) * 60000) : null;
  participant.isMuted = isMuted;
  participant.mutedUntil = mutedUntil;
  await participant.save();
  const embedded = room.participants.find((item) => item.user.equals(target._id));
  if (embedded) {
    embedded.isMuted = isMuted;
    embedded.mutedUntil = mutedUntil;
  }
  await room.save();

  const payload = {
    roomId: room._id,
    userId: target._id,
    muted: isMuted,
    mutedUntil,
    unmutedBy: isMuted ? undefined : actor._id,
    mutedBy: isMuted ? actor._id : undefined,
  };
  safeBroadcastToRoom(room, 'moderation:muted', payload);
  await audit(room, actor, isMuted ? 'room.muted' : 'room.unmuted', {
    targetUserId: target._id,
    durationMin: isMuted ? Number(body.durationMin) : null,
  });
  return { userId: target._id, muted: isMuted, mutedUntil };
};

const ban = async (roomId, body, actor) => {
  const room = await findRoom(roomId);
  const moderatorRole = await authorizeModerator(room, actor);
  const target = await authorizeTarget(room, actor, moderatorRole, body.userId);
  const activeBan = await Ban.findOne({
    room: room._id,
    user: target._id,
    scope: 'room',
    isActive: true,
    $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }],
  });

  if (body.unban) {
    if (activeBan) {
      activeBan.isActive = false;
      await activeBan.save();
    }
    safeBroadcastToRoom(room, 'moderation:banned', {
      roomId: room._id,
      userId: target._id,
      banned: false,
      unbannedBy: actor._id,
    });
    await audit(room, actor, 'room.unbanned', { targetUserId: target._id });
    return { userId: target._id, banned: false };
  }

  if (activeBan) throw ApiError.conflict('This user is already banned from the room.');
  const banRecord = await Ban.create({
    room: room._id,
    user: target._id,
    bannedBy: actor._id,
    scope: 'room',
    reason: body.reason,
  });
  const payload = {
    roomId: room._id,
    userId: target._id,
    reason: body.reason,
    bannedBy: actor._id,
  };
  safeBroadcastToRoom(room, 'moderation:banned', payload);
  if (await roomRoleFor(room, target._id)) await removeFromRoom(room, target);
  await disconnectTargetSockets(room, target._id);
  await audit(room, actor, 'room.banned', { targetUserId: target._id, reason: body.reason });
  return { ban: banRecord, banned: true };
};

const createReport = async (roomId, body, reporter) => {
  const room = await findRoom(roomId);
  if (!(await roomRoleFor(room, reporter._id))) {
    throw ApiError.forbidden('Only an active room participant can submit a report.');
  }
  const targetId = body.targetId;
  if (!mongoose.isValidObjectId(targetId)) {
    throw ApiError.badRequest('targetId must be a valid object ID.');
  }
  const reportData = {
    reporter: reporter._id,
    room: room._id,
    targetType: body.targetType,
    targetId,
    reason: body.reason,
    details: body.details || '',
  };
  if (body.targetType === 'user') {
    const targetUser = await User.findById(targetId).select('_id');
    if (!targetUser) throw ApiError.notFound('Reported user not found.');
    reportData.reportedUser = targetUser._id;
  } else if (body.targetType === 'message') {
    const message = await ChatMessage.findOne({ _id: targetId, room: room._id });
    if (!message) throw ApiError.notFound('Reported message was not found in this room.');
    reportData.reportedUser = message.user;
  } else if (!room._id.equals(targetId)) {
    throw ApiError.badRequest('A room report targetId must match this room.');
  }
  const report = await Report.create(reportData);
  await audit(room, reporter, 'room.report_submitted', {
    reportId: report._id,
    targetType: report.targetType,
    targetId: report.targetId,
  });
  return report;
};

const listReports = async (roomId, query, actor) => {
  const room = await findRoom(roomId);
  await authorizeModerator(room, actor);
  const { page, limit, skip } = getPaginationOptions(query, { defaultLimit: 20, maxLimit: 100 });
  const filter = { room: room._id };
  if (query.status) filter.status = query.status;
  const [reports, totalCount] = await Promise.all([
    Report.find(filter)
      .populate('reporter', 'name username avatar')
      .populate('reportedUser', 'name username avatar')
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Report.countDocuments(filter),
  ]);
  return { reports, meta: formatPaginationMeta(totalCount, page, limit) };
};

const resolveReport = async (roomId, reportId, body, actor) => {
  const room = await findRoom(roomId);
  await authorizeModerator(room, actor);
  const report = await Report.findOne({ _id: reportId, room: room._id });
  if (!report) throw ApiError.notFound('Report not found.');

  report.actionTaken = body.actionTaken || '';
  report.escalatedToAdmin = Boolean(body.escalateToAdmin);
  report.status = report.escalatedToAdmin ? 'reviewed' : body.status || 'resolved';
  report.reviewedBy = actor._id;
  report.resolutionNotes = report.actionTaken;
  report.resolvedAt = report.escalatedToAdmin ? null : new Date();
  await report.save();
  await audit(room, actor, 'room.report_resolved', {
    reportId: report._id,
    status: report.status,
    actionTaken: report.actionTaken,
    escalatedToAdmin: report.escalatedToAdmin,
  });
  return report;
};

const updateParticipantRole = async (roomId, targetUserId, role, actor) => {
  const room = await findRoom(roomId);
  if (room.host.toString() !== actor._id.toString()) {
    throw ApiError.forbidden('Only the room host can change participant roles.');
  }
  if (actor._id.toString() === targetUserId) {
    throw ApiError.badRequest('The host cannot change their own room role.');
  }
  const target = await User.findById(targetUserId).select('role');
  if (!target) throw ApiError.notFound('Target user not found.');
  if (target.role === 'admin') {
    throw ApiError.forbidden('Room hosts cannot change a platform administrator’s role.');
  }
  const participant = await RoomParticipant.findOne({
    room: room._id,
    user: target._id,
    isActive: true,
  });
  if (!participant)
    throw ApiError.notFound('Target user is not an active participant in this room.');
  if (participant.role === 'host') {
    throw ApiError.badRequest('Use host transfer to change the primary host.');
  }
  participant.role = role;
  await participant.save();
  const embedded = room.participants.find((item) => item.user.equals(target._id));
  if (embedded) embedded.role = role;
  await room.save();
  safeBroadcastToRoom(room, 'room:participant_role_updated', {
    userId: target._id,
    role,
  });
  await audit(room, actor, 'room.participant_role_changed', {
    targetUserId: target._id,
    role,
  });
  return participant;
};

module.exports = {
  kick,
  mute,
  ban,
  createReport,
  listReports,
  resolveReport,
  updateParticipantRole,
};
