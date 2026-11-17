const { body, param } = require('express-validator');

const roomIdField = (field) =>
  body(field).isMongoId().withMessage(`${field} must be a valid room ID`);

const chatValidator = [
  roomIdField('roomId'),
  body('message')
    .isString()
    .trim()
    .notEmpty()
    .isLength({ min: 1, max: 2000 })
    .withMessage('message must be between 1 and 2000 characters'),
];

const recommendationValidator = [roomIdField('roomId')];

const playlistValidator = [
  body('prompt')
    .isString()
    .trim()
    .notEmpty()
    .isLength({ min: 3, max: 500 })
    .withMessage('prompt must be between 3 and 500 characters'),
  body('save').optional().isBoolean().withMessage('save must be a boolean'),
  body('isPublic').optional().isBoolean().withMessage('isPublic must be a boolean'),
];

const roomIdParamValidator = [
  param('roomId').isMongoId().withMessage('roomId must be a valid room ID'),
];

const moderationValidator = [
  roomIdField('roomId'),
  body('text')
    .isString()
    .trim()
    .notEmpty()
    .isLength({ max: 1000 })
    .withMessage('text must be between 1 and 1000 characters'),
];

module.exports = {
  chatValidator,
  recommendationValidator,
  playlistValidator,
  roomIdParamValidator,
  moderationValidator,
};
