const userService = require('../services/userService');
const ApiResponse = require('../utils/ApiResponse');
const asyncHandler = require('../utils/asyncHandler');

/**
 * Get current user profile
 * GET /api/v1/users/me
 */
const getProfile = asyncHandler(async (req, res) => {
  const user = await userService.getProfile(req.user._id);
  return ApiResponse.success(res, 'Profile retrieved successfully', { user });
});

/**
 * Update current user profile
 * PUT /api/v1/users/me and PATCH /api/v1/users/profile
 */
const updateProfile = asyncHandler(async (req, res) => {
  const user = await userService.updateProfile(req.user._id, req.body);
  return ApiResponse.success(res, 'Profile updated successfully', { user });
});

/**
 * Change current user password
 * PUT /api/v1/users/me/password and PATCH /api/v1/users/change-password
 */
const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  const result = await userService.changePassword(req.user._id, currentPassword, newPassword);
  return ApiResponse.success(res, result.message);
});

/**
 * Get public profile of user
 * GET /api/v1/users/:id/public
 */
const getPublicProfile = asyncHandler(async (req, res) => {
  const profile = await userService.getPublicProfile(req.params.id);
  return ApiResponse.success(res, 'Public profile retrieved successfully', { profile });
});

/**
 * Get all users (Admin only)
 * GET /api/v1/users
 */
const getAllUsers = asyncHandler(async (req, res) => {
  const { users, meta } = await userService.getAllUsers(req.query);
  return ApiResponse.success(res, 'Users retrieved successfully', { users }, meta);
});

/**
 * Get user by ID (Admin only)
 * GET /api/v1/users/:id
 */
const getUserById = asyncHandler(async (req, res) => {
  const user = await userService.getUserById(req.params.id);
  return ApiResponse.success(res, 'User retrieved successfully', { user });
});

/**
 * Update user status (Active / Suspended / Banned) (Admin only)
 * PATCH /api/v1/users/:id/status
 */
const updateUserStatus = asyncHandler(async (req, res) => {
  const user = await userService.updateUserStatus(req.params.id, req.body);
  return ApiResponse.success(
    res,
    `User status updated to '${user.status}' successfully`,
    { user }
  );
});

module.exports = {
  getProfile,
  updateProfile,
  changePassword,
  getPublicProfile,
  getAllUsers,
  getUserById,
  updateUserStatus,
};
