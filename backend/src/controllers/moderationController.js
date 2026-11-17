const moderationService = require('../services/moderationService');
const ApiResponse = require('../utils/ApiResponse');
const asyncHandler = require('../utils/asyncHandler');

const kick = asyncHandler(async (req, res) => {
  const result = await moderationService.kick(req.params.roomId, req.body, req.user);
  return ApiResponse.success(res, 'Participant kicked from the room', result);
});

const mute = asyncHandler(async (req, res) => {
  const result = await moderationService.mute(req.params.roomId, req.body, req.user);
  return ApiResponse.success(
    res,
    result.muted ? 'Participant muted' : 'Participant unmuted',
    result
  );
});

const ban = asyncHandler(async (req, res) => {
  const result = await moderationService.ban(req.params.roomId, req.body, req.user);
  return ApiResponse.success(
    res,
    result.banned ? 'Participant banned from the room' : 'Room ban revoked',
    result
  );
});

const createReport = asyncHandler(async (req, res) => {
  const report = await moderationService.createReport(req.params.roomId, req.body, req.user);
  return ApiResponse.created(res, 'Report submitted successfully', { report });
});

const listReports = asyncHandler(async (req, res) => {
  const { reports, meta } = await moderationService.listReports(
    req.params.roomId,
    req.query,
    req.user
  );
  return ApiResponse.success(res, 'Room reports retrieved successfully', { reports }, meta);
});

const resolveReport = asyncHandler(async (req, res) => {
  const report = await moderationService.resolveReport(
    req.params.roomId,
    req.params.reportId,
    req.body,
    req.user
  );
  return ApiResponse.success(res, 'Report updated successfully', { report });
});

const updateParticipantRole = asyncHandler(async (req, res) => {
  const participant = await moderationService.updateParticipantRole(
    req.params.roomId,
    req.params.userId,
    req.body.role,
    req.user
  );
  return ApiResponse.success(res, `Participant role updated to ${req.body.role}`, {
    participant,
  });
});

module.exports = {
  kick,
  mute,
  ban,
  createReport,
  listReports,
  resolveReport,
  updateParticipantRole,
};
