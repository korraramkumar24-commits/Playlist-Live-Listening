const env = require('./env');
const ApiError = require('../utils/ApiError');

const allowedOrigins = new Set([
  env.CLIENT_URL,
  ...env.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
]);

const isAllowedOrigin = (origin) => !origin || allowedOrigins.has(origin);

const rejectDisallowedOrigin = (origin, callback, message) => {
  if (isAllowedOrigin(origin)) return callback(null, true);
  return callback(new ApiError(403, message));
};

module.exports = { isAllowedOrigin, rejectDisallowedOrigin };
