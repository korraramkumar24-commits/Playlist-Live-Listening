const express = require('express');
const userController = require('../controllers/userController');
const { protect, authorizeGlobal } = require('../middleware/auth');
const validate = require('../middleware/validate');
const {
  updateProfileValidator,
  changePasswordValidator,
  mongoIdParamValidator,
  updateUserStatusValidator,
} = require('../validators/userValidators');

const router = express.Router();

// Public User profile endpoint
router.get('/:id/public', userController.getPublicProfile);

// Authenticated User endpoints (supports both PUT /me and PATCH /profile conventions)
router.get('/me', protect, userController.getProfile);
router.get('/profile', protect, userController.getProfile);

router.put('/me', protect, validate(updateProfileValidator), userController.updateProfile);
router.patch('/profile', protect, validate(updateProfileValidator), userController.updateProfile);

router.put('/me/password', protect, validate(changePasswordValidator), userController.changePassword);
router.patch('/change-password', protect, validate(changePasswordValidator), userController.changePassword);

// Admin-only management endpoints
router.get('/', protect, authorizeGlobal('admin'), userController.getAllUsers);
router.get(
  '/:id',
  protect,
  authorizeGlobal('admin'),
  validate(mongoIdParamValidator('id')),
  userController.getUserById
);
router.patch(
  '/:id/status',
  protect,
  authorizeGlobal('admin'),
  validate(updateUserStatusValidator),
  userController.updateUserStatus
);

module.exports = router;
