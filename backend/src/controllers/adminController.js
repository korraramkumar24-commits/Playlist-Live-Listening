const adminService = require('../services/adminService');
const ApiResponse = require('../utils/ApiResponse');
const asyncHandler = require('../utils/asyncHandler');

const getUsers = asyncHandler(async (req, res) => {
  const { users, meta } = await adminService.getUsers(req.query);
  return ApiResponse.success(res, 'Users retrieved successfully', { users }, meta);
});

const updateUser = asyncHandler(async (req, res) => {
  const result = await adminService.updateUser(req.params.id, req.body, req.user, req);
  return ApiResponse.success(res, 'User account updated successfully', result);
});

const getRooms = asyncHandler(async (req, res) => {
  const { rooms, meta } = await adminService.getRooms(req.query);
  return ApiResponse.success(res, 'Rooms retrieved successfully', { rooms }, meta);
});

const closeRoom = asyncHandler(async (req, res) => {
  const result = await adminService.closeRoom(req.params.id, req.user, req);
  return ApiResponse.success(res, 'Room force-closed successfully', result);
});

const getStats = asyncHandler(async (_req, res) => {
  const stats = await adminService.getStats();
  return ApiResponse.success(res, 'Platform statistics retrieved successfully', stats);
});

const getReports = asyncHandler(async (req, res) => {
  const { reports, meta } = await adminService.getReports(req.query);
  return ApiResponse.success(res, 'Reports retrieved successfully', { reports }, meta);
});

const resolveReport = asyncHandler(async (req, res) => {
  const report = await adminService.resolveReport(req.params.id, req.body, req.user, req);
  return ApiResponse.success(res, 'Report resolved successfully', { report });
});

const getPayouts = asyncHandler(async (req, res) => {
  const { payouts, meta } = await adminService.getPayouts(req.query);
  return ApiResponse.success(res, 'Payouts retrieved successfully', { payouts }, meta);
});

const decidePayout = asyncHandler(async (req, res) => {
  const payout = await adminService.decidePayout(req.params.id, req.body, req.user, req);
  return ApiResponse.success(res, `Payout ${req.body.decision} successfully`, { payout });
});

const getAuditLogs = asyncHandler(async (req, res) => {
  const { logs, meta } = await adminService.getAuditLogs(req.query);
  return ApiResponse.success(res, 'Audit logs retrieved successfully', { logs }, meta);
});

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
