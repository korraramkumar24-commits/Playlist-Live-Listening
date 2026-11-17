const { param, query } = require('express-validator');

const providerParam = [
  param('provider').isIn(['spotify', 'itunes']).withMessage('provider must be spotify or itunes'),
];

const searchMusicValidator = [
  query('q').isString().trim().notEmpty().withMessage('q is required'),
  query('type')
    .optional()
    .isIn(['track', 'podcast', 'album'])
    .withMessage('type must be track, podcast, or album'),
  query('provider')
    .optional()
    .isIn(['spotify', 'itunes'])
    .withMessage('provider must be spotify or itunes'),
  query('limit')
    .optional()
    .isInt({ min: 1, max: 50 })
    .withMessage('limit must be between 1 and 50'),
  query('offset')
    .optional()
    .isInt({ min: 0, max: 1000 })
    .withMessage('offset must be between 0 and 1000'),
];

const trackParams = [
  ...providerParam,
  param('externalId').trim().notEmpty().isLength({ max: 200 }),
];

const callbackValidator = [
  ...providerParam,
  query('error').optional().isString(),
  query('code')
    .if(query('error').not().exists())
    .isString()
    .trim()
    .notEmpty()
    .withMessage('OAuth code is required'),
  query('state')
    .if(query('error').not().exists())
    .isString()
    .trim()
    .notEmpty()
    .withMessage('OAuth state is required'),
];

module.exports = { providerParam, searchMusicValidator, trackParams, callbackValidator };
