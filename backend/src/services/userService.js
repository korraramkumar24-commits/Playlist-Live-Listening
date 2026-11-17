const User = require('../models/User');
const Playlist = require('../models/Playlist');
const Room = require('../models/Room');
const RefreshToken = require('../models/RefreshToken');
const ApiError = require('../utils/ApiError');
const { getPaginationOptions, formatPaginationMeta } = require('../utils/pagination');

/**
 * Get user profile by ID
 * @param {string} userId
 */
const getProfile = async (userId) => {
  const user = await User.findById(userId).lean();
  if (!user) {
    throw ApiError.notFound('User not found.');
  }
  return user;
};

/**
 * Update user self-profile (name, avatar, bio, preferences)
 * @param {string} userId
 * @param {object} updateData
 */
const updateProfile = async (userId, updateData) => {
  const allowedUpdates = ['name', 'avatar', 'bio', 'preferences'];
  const updates = {};

  allowedUpdates.forEach((field) => {
    if (updateData[field] !== undefined) {
      updates[field] = updateData[field];
    }
  });

  const user = await User.findByIdAndUpdate(userId, updates, {
    new: true,
    runValidators: true,
  });

  if (!user) {
    throw ApiError.notFound('User not found.');
  }

  return user;
};

/**
 * Change current user password
 * @param {string} userId
 * @param {string} currentPassword
 * @param {string} newPassword
 */
const changePassword = async (userId, currentPassword, newPassword) => {
  const user = await User.findById(userId).select('+password');
  if (!user) {
    throw ApiError.notFound('User not found.');
  }

  const isMatch = await user.comparePassword(currentPassword);
  if (!isMatch) {
    throw ApiError.badRequest('Current password provided is incorrect.');
  }

  user.password = newPassword;
  user.refreshToken = undefined; // Revoke active sessions on password change
  await Promise.all([
    user.save(),
    RefreshToken.updateMany({ user: userId, revokedAt: null }, { revokedAt: new Date() }),
  ]);

  return { message: 'Password changed successfully. Please log in with your new credentials.' };
};

/**
 * Get public user profile (safe fields, playlists count, rooms hosted)
 * @param {string} idOrUsername
 */
const getPublicProfile = async (idOrUsername) => {
  const isObjectId = /^[0-9a-fA-F]{24}$/.test(idOrUsername);
  const query = isObjectId ? { _id: idOrUsername } : { username: idOrUsername.toLowerCase() };

  const user = await User.findOne(query).select(
    'name username avatar bio preferences.favoriteGenres createdAt status'
  );
  if (!user) {
    throw ApiError.notFound('User not found.');
  }

  if (user.status === 'banned') {
    throw ApiError.notFound('This profile is not available.');
  }

  // Count public playlists and active rooms hosted by this user
  const [publicPlaylistsCount, hostedRoomsCount] = await Promise.all([
    Playlist.countDocuments({ owner: user._id, isPublic: true }),
    Room.countDocuments({ host: user._id, isActive: true, isPrivate: false }),
  ]);

  return {
    _id: user._id,
    name: user.name,
    username: user.username,
    avatar: user.avatar,
    bio: user.bio,
    favoriteGenres: user.preferences?.favoriteGenres || [],
    createdAt: user.createdAt,
    stats: {
      publicPlaylistsCount,
      hostedRoomsCount,
    },
  };
};

/**
 * Get all users with search and pagination (Admin only)
 * @param {object} query - req.query
 */
const getAllUsers = async (query) => {
  const { page, limit, skip, sort } = getPaginationOptions(query, {
    defaultSort: { createdAt: -1 },
  });

  const filter = {};
  if (query.search) {
    filter.$or = [
      { name: { $regex: query.search, $options: 'i' } },
      { username: { $regex: query.search, $options: 'i' } },
      { email: { $regex: query.search, $options: 'i' } },
    ];
  }

  if (query.role) {
    filter.role = query.role;
  }

  if (query.status) {
    filter.status = query.status;
  }

  if (query.isActive !== undefined) {
    filter.isActive = query.isActive === 'true' || query.isActive === true;
  }

  const [users, totalCount] = await Promise.all([
    User.find(filter).sort(sort).skip(skip).limit(limit).lean(),
    User.countDocuments(filter),
  ]);

  const meta = formatPaginationMeta(totalCount, page, limit);
  return { users, meta };
};

/**
 * Get user by ID (Admin)
 * @param {string} userId
 */
const getUserById = async (userId) => {
  const user = await User.findById(userId).lean();
  if (!user) {
    throw ApiError.notFound('User not found.');
  }
  return user;
};

/**
 * Update user status (Active / Suspended / Banned) (Admin)
 * @param {string} userId
 * @param {string} status
 */
const updateUserStatus = async (userId, { status, isActive }) => {
  const update = {};
  if (status) {
    update.status = status;
    update.isActive = status === 'active';
  } else if (isActive !== undefined) {
    update.isActive = isActive;
    update.status = isActive ? 'active' : 'suspended';
  }

  if (update.status && update.status !== 'active') {
    update.refreshToken = null;
  }

  const user = await User.findByIdAndUpdate(userId, update, { new: true });
  if (!user) {
    throw ApiError.notFound('User not found.');
  }

  return user;
};

module.exports = {
  getProfile,
  updateProfile,
  changePassword,
  getPublicProfile,
  getAllUsers,
  getUserById,
  updateUserStatus,
};
