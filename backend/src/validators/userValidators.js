const { body, param } = require('express-validator');

const updateProfileValidator = [
  body('name')
    .optional()
    .trim()
    .isLength({ min: 2, max: 60 })
    .withMessage('Name must be between 2 and 60 characters'),
  body('avatar')
    .optional()
    .trim()
    .isURL()
    .withMessage('Avatar must be a valid URL'),
  body('bio')
    .optional()
    .trim()
    .isLength({ max: 300 })
    .withMessage('Bio cannot exceed 300 characters'),
  body('preferences.favoriteGenres')
    .optional()
    .isArray()
    .withMessage('favoriteGenres must be an array of strings'),
  body('preferences.theme')
    .optional()
    .isIn(['dark', 'light', 'system'])
    .withMessage('Theme must be one of: dark, light, system'),
  body('preferences.notifications')
    .optional()
    .isBoolean()
    .withMessage('notifications must be a boolean'),
];

const changePasswordValidator = [
  body('currentPassword')
    .notEmpty()
    .withMessage('Current password is required'),
  body('newPassword')
    .notEmpty()
    .withMessage('New password is required')
    .isLength({ min: 6 })
    .withMessage('New password must be at least 6 characters long'),
];

const mongoIdParamValidator = (paramName = 'id') => [
  param(paramName)
    .isMongoId()
    .withMessage(`Invalid ${paramName} identifier format`),
];

const updateUserStatusValidator = [
  ...mongoIdParamValidator('id'),
  body('status')
    .optional()
    .isIn(['active', 'suspended', 'banned'])
    .withMessage('status must be one of: active, suspended, banned'),
  body('isActive')
    .optional()
    .isBoolean()
    .withMessage('isActive must be a boolean (true or false)'),
];

module.exports = {
  updateProfileValidator,
  changePasswordValidator,
  mongoIdParamValidator,
  updateUserStatusValidator,
};
