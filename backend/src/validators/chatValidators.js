const { body, param, query } = require('express-validator');

const roomMessageParams = [
  param('roomId')
    .trim()
    .custom((value) => /^[a-f\d]{24}$/i.test(value) || /^JAM-[a-z\d]{6}$/i.test(value))
    .withMessage('roomId must be a room ID or a valid room code'),
];

const getMessagesValidator = [
  ...roomMessageParams,
  query('before').optional().isMongoId().withMessage('before must be a valid message ID'),
  query('limit')
    .optional()
    .isInt({ min: 1, max: 100 })
    .withMessage('limit must be between 1 and 100'),
];

const sendMessageValidator = [
  ...roomMessageParams,
  body('text')
    .isString()
    .withMessage('text must be a string')
    .bail()
    .trim()
    .notEmpty()
    .withMessage('text is required')
    .isLength({ max: 1000 })
    .withMessage('text cannot exceed 1000 characters'),
  body('replyTo').optional().isMongoId().withMessage('replyTo must be a valid message ID'),
];

const messageParams = [
  ...roomMessageParams,
  param('messageId').isMongoId().withMessage('messageId must be a valid message ID'),
];

const reactToMessageValidator = [
  ...messageParams,
  body('emoji')
    .isString()
    .withMessage('emoji must be a string')
    .bail()
    .trim()
    .notEmpty()
    .isLength({ max: 16 })
    .withMessage('emoji must be between 1 and 16 characters'),
];

const pinMessageValidator = [
  ...messageParams,
  body('isPinned').optional().isBoolean().withMessage('isPinned must be a boolean'),
];

module.exports = {
  getMessagesValidator,
  sendMessageValidator,
  messageParams,
  reactToMessageValidator,
  pinMessageValidator,
};
