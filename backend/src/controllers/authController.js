const authService = require('../services/authService');
const ApiResponse = require('../utils/ApiResponse');
const asyncHandler = require('../utils/asyncHandler');

/**
 * Register user
 * POST /api/v1/auth/register
 */
const register = asyncHandler(async (req, res) => {
  const result = await authService.register(req.body);
  return ApiResponse.created(res, 'User registered successfully', result);
});

/**
 * Login user
 * POST /api/v1/auth/login
 */
const login = asyncHandler(async (req, res) => {
  const result = await authService.login(req.body, req.ip);
  return ApiResponse.success(res, 'User logged in successfully', result);
});

/**
 * Refresh tokens
 * POST /api/v1/auth/refresh and POST /api/v1/auth/refresh-token
 */
const refreshTokens = asyncHandler(async (req, res) => {
  const { refreshToken } = req.body;
  const result = await authService.refreshTokens(refreshToken, req.ip);
  return ApiResponse.success(res, 'Tokens refreshed successfully', result);
});

/**
 * Logout user
 * POST /api/v1/auth/logout
 */
const logout = asyncHandler(async (req, res) => {
  await authService.logout(req.user._id);
  return ApiResponse.success(res, 'Logged out successfully');
});

/**
 * Get current authenticated user
 * GET /api/v1/auth/me
 */
const getMe = asyncHandler(async (req, res) => {
  return ApiResponse.success(res, 'User profile retrieved successfully', { user: req.user });
});

/**
 * Request password reset email
 * POST /api/v1/auth/forgot-password
 */
const forgotPassword = asyncHandler(async (req, res) => {
  const result = await authService.forgotPassword(req.body.email);
  return ApiResponse.success(res, result.message);
});

/**
 * Reset password using token
 * POST /api/v1/auth/reset-password/:token
 */
const resetPassword = asyncHandler(async (req, res) => {
  const result = await authService.resetPassword(req.params.token, req.body.password);
  return ApiResponse.success(res, result.message);
});

module.exports = {
  register,
  login,
  refreshTokens,
  logout,
  getMe,
  forgotPassword,
  resetPassword,
};
