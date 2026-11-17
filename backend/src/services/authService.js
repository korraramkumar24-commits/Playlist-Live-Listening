const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const User = require('../models/User');
const RefreshToken = require('../models/RefreshToken');
const emailService = require('./emailService');
const ApiError = require('../utils/ApiError');
const env = require('../config/env');

/**
 * Safely hash a refresh token using SHA-256 pre-hashing before bcrypt.
 * This guarantees the input fits within bcrypt's 72-byte ceiling while retaining full cryptographic entropy.
 */
const hashRefreshToken = async (token) => {
  const tokenSha = crypto.createHash('sha256').update(token).digest('hex');
  const salt = await bcrypt.genSalt(10);
  return bcrypt.hash(tokenSha, salt);
};

/**
 * Compare plain refresh token against stored bcrypt hash of its SHA-256 digest
 */
const compareRefreshToken = async (plainToken, hashedToken) => {
  if (!plainToken || !hashedToken) return false;
  const tokenSha = crypto.createHash('sha256').update(plainToken).digest('hex');
  return bcrypt.compare(tokenSha, hashedToken);
};

const getRefreshTokenExpiry = (token) => new Date(jwt.decode(token).exp * 1000);

const revokeRefreshTokens = async (userId) =>
  RefreshToken.updateMany({ user: userId, revokedAt: null }, { revokedAt: new Date() });

/**
 * Register a new user with unique email and username
 * @param {object} userData - { name, email, password, username, role }
 */
const register = async ({ name, email, password, username }) => {
  // Check if email already registered
  const existingEmail = await User.findOne({ email });
  if (existingEmail) {
    throw ApiError.conflict('An account with this email address already exists.');
  }

  // Generate username fallback if not explicitly provided
  const chosenUsername =
    username || `user_${Date.now().toString(36)}_${Math.random().toString(36).substring(7)}`;

  // Check if username already taken
  const existingUsername = await User.findOne({ username: chosenUsername.toLowerCase() });
  if (existingUsername) {
    throw ApiError.conflict('This username is already taken. Please choose another.');
  }

  // Create new user (pre-save hook hashes password)
  const user = new User({
    name,
    email,
    username: chosenUsername.toLowerCase(),
    password,
    role: 'user',
    status: 'active',
  });

  const accessToken = user.generateAccessToken();
  const refreshToken = user.generateRefreshToken();

  // Store hashed refresh token in database
  user.refreshToken = await hashRefreshToken(refreshToken);
  await user.save();

  // Record in RefreshToken collection
  await RefreshToken.create({
    user: user._id,
    token: user.refreshToken,
    expiresAt: getRefreshTokenExpiry(refreshToken),
  });

  return {
    user: user.toJSON(),
    accessToken,
    refreshToken,
  };
};

/**
 * Login existing user with email or username and password
 * @param {object} credentials - { email, password }
 * @param {string} [ipAddress]
 */
const login = async ({ email, password }, ipAddress = '') => {
  // Allow login with either email or username
  const user = await User.findOne({
    $or: [{ email: email.toLowerCase() }, { username: email.toLowerCase() }],
  }).select('+password +refreshToken +status +isActive');

  if (!user) {
    throw ApiError.unauthorized('Invalid email/username or password.');
  }

  // Check account status
  if (user.status === 'banned') {
    throw ApiError.forbidden('Your account has been permanently banned from the platform.');
  }

  if (user.status === 'suspended' || !user.isActive) {
    throw ApiError.forbidden('Your account has been suspended. Please contact support.');
  }

  const isMatch = await user.comparePassword(password);
  if (!isMatch) {
    throw ApiError.unauthorized('Invalid email/username or password.');
  }

  const accessToken = user.generateAccessToken();
  const refreshToken = user.generateRefreshToken();

  // Only the latest refresh token is valid for the account.
  const newHash = await hashRefreshToken(refreshToken);
  await Promise.all([
    User.findByIdAndUpdate(user._id, { refreshToken: newHash }),
    revokeRefreshTokens(user._id),
  ]);

  // Record in RefreshToken collection
  await RefreshToken.create({
    user: user._id,
    token: newHash,
    expiresAt: getRefreshTokenExpiry(refreshToken),
    createdByIp: ipAddress,
  });

  return {
    user: user.toJSON(),
    accessToken,
    refreshToken,
  };
};

/**
 * Refresh access and refresh tokens (Token Rotation with Reuse Detection)
 * @param {string} incomingRefreshToken
 * @param {string} [ipAddress]
 */
const refreshTokens = async (incomingRefreshToken, ipAddress = '') => {
  if (!incomingRefreshToken) {
    throw ApiError.badRequest('Refresh token is required.');
  }

  let decoded;
  try {
    decoded = jwt.verify(incomingRefreshToken, env.JWT_REFRESH_SECRET);
  } catch (_err) {
    throw ApiError.unauthorized('Invalid or expired refresh token. Please log in again.');
  }

  const user = await User.findById(decoded.id).select('+refreshToken +status +isActive');
  if (!user || !user.refreshToken) {
    throw ApiError.unauthorized('Refresh token is invalid or has been revoked.');
  }

  if (user.status === 'banned') {
    throw ApiError.forbidden('Your account has been banned.');
  }

  if (user.status === 'suspended' || !user.isActive) {
    throw ApiError.forbidden('Your account has been suspended.');
  }

  // Compare incoming token with stored hash
  const isMatch = await compareRefreshToken(incomingRefreshToken, user.refreshToken);
  if (!isMatch) {
    // Suspected token reuse attack: revoke all tokens immediately for this user!
    await User.findByIdAndUpdate(user._id, { $unset: { refreshToken: 1 } });
    await RefreshToken.updateMany({ user: user._id }, { revokedAt: new Date() });
    throw ApiError.unauthorized(
      'Compromised or reused refresh token detected. All active sessions have been revoked for your security.'
    );
  }

  // Generate new token pair (rotation)
  const newAccessToken = user.generateAccessToken();
  const newRefreshToken = user.generateRefreshToken();

  const newHash = await hashRefreshToken(newRefreshToken);
  const rotatedUser = await User.findOneAndUpdate(
    { _id: user._id, refreshToken: user.refreshToken },
    { refreshToken: newHash },
    { new: true }
  );

  if (!rotatedUser) {
    await Promise.all([
      User.findByIdAndUpdate(user._id, { $unset: { refreshToken: 1 } }),
      revokeRefreshTokens(user._id),
    ]);
    throw ApiError.unauthorized(
      'Compromised or reused refresh token detected. All active sessions have been revoked for your security.'
    );
  }

  // Revoke the consumed token's audit record before recording its replacement.
  await RefreshToken.updateMany(
    { user: user._id, token: user.refreshToken, revokedAt: null },
    { revokedAt: new Date(), replacedByToken: newHash }
  );
  await RefreshToken.create({
    user: user._id,
    token: newHash,
    expiresAt: getRefreshTokenExpiry(newRefreshToken),
    createdByIp: ipAddress,
  });

  return {
    accessToken: newAccessToken,
    refreshToken: newRefreshToken,
  };
};

/**
 * Logout user and revoke refresh token
 * @param {string} userId
 */
const logout = async (userId) => {
  await Promise.all([
    User.findByIdAndUpdate(userId, { $unset: { refreshToken: 1 } }),
    revokeRefreshTokens(userId),
  ]);
};

/**
 * Initiate Forgot Password Flow: generates reset token and sends email via nodemailer
 * @param {string} email
 */
const forgotPassword = async (email) => {
  const user = await User.findOne({ email: email.toLowerCase() });

  // Security best practice: return success even if user not found to prevent user enumeration
  if (!user) {
    return {
      message: 'If that email address is registered, a password reset link has been sent.',
    };
  }

  const resetToken = user.generatePasswordResetToken();
  await user.save();

  // Send email via nodemailer
  await emailService.sendPasswordResetEmail({
    to: user.email,
    name: user.name,
    resetToken,
  });

  return {
    message: 'If that email address is registered, a password reset link has been sent.',
  };
};

/**
 * Reset Password using Token
 * @param {string} rawToken
 * @param {string} newPassword
 */
const resetPassword = async (rawToken, newPassword) => {
  const hashedToken = crypto.createHash('sha256').update(rawToken).digest('hex');

  const user = await User.findOne({
    resetPasswordToken: hashedToken,
    resetPasswordExpires: { $gt: new Date() },
  }).select('+password +resetPasswordToken +resetPasswordExpires');

  if (!user) {
    throw ApiError.badRequest('Password reset token is invalid or has expired.');
  }

  user.password = newPassword;
  user.resetPasswordToken = undefined;
  user.resetPasswordExpires = undefined;
  user.refreshToken = undefined; // Invalidate active sessions to require clean login
  await Promise.all([user.save(), revokeRefreshTokens(user._id)]);

  return {
    message: 'Password has been reset successfully. Please log in with your new credentials.',
  };
};

module.exports = {
  register,
  login,
  refreshTokens,
  logout,
  forgotPassword,
  resetPassword,
};
