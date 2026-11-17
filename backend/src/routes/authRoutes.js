const express = require('express');
const authController = require('../controllers/authController');
const { protect } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { authLimiter } = require('../middleware/rateLimiter');
const {
  registerValidator,
  loginValidator,
  refreshTokenValidator,
  forgotPasswordValidator,
  resetPasswordValidator,
} = require('../validators/authValidators');

const router = express.Router();

// Public Authentication endpoints (rate-limited)
router.post('/register', authLimiter, validate(registerValidator), authController.register);
router.post('/login', authLimiter, validate(loginValidator), authController.login);

// Token Refresh endpoints (supports both /refresh and /refresh-token)
router.post('/refresh', authLimiter, validate(refreshTokenValidator), authController.refreshTokens);
router.post(
  '/refresh-token',
  authLimiter,
  validate(refreshTokenValidator),
  authController.refreshTokens
);

// Password Reset endpoints
router.post(
  '/forgot-password',
  authLimiter,
  validate(forgotPasswordValidator),
  authController.forgotPassword
);
router.post(
  '/reset-password/:token',
  authLimiter,
  validate(resetPasswordValidator),
  authController.resetPassword
);

// Protected Authentication endpoints
router.post('/logout', protect, authController.logout);
router.get('/me', protect, authController.getMe);

module.exports = router;
