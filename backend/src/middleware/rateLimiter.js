const rateLimit = require('express-rate-limit');
const env = require('../config/env');
const ApiError = require('../utils/ApiError');
const { createRateLimitStore } = require('../config/redis');

const createLimiter = ({ windowMs, max, message, prefix }) => {
  const store = createRateLimitStore(prefix);
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    passOnStoreError: false,
    ...(store ? { store } : {}),
    handler: (_req, _res, next) => next(new ApiError(429, message)),
    skip: () => env.NODE_ENV === 'test',
  });
};

const apiLimiter = createLimiter({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_MAX,
  message: 'Too many requests from this IP address. Please try again later.',
  prefix: 'rate-limit:api:',
});
const authLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  max: env.AUTH_RATE_LIMIT_MAX,
  message: 'Too many authentication attempts. Please wait 15 minutes before trying again.',
  prefix: 'rate-limit:auth:',
});
const aiLimiter = createLimiter({
  windowMs: 60 * 1000,
  max: 20,
  message: 'Too many AI requests. Please try again in a minute.',
  prefix: 'rate-limit:ai:',
});
const paymentLimiter = createLimiter({
  windowMs: 60 * 1000,
  max: 30,
  message: 'Too many payment requests. Please try again in a minute.',
  prefix: 'rate-limit:payments:',
});
const roomLimiter = createLimiter({
  windowMs: 60 * 1000,
  max: 180,
  message: 'Too many room requests. Please try again in a minute.',
  prefix: 'rate-limit:rooms:',
});
const musicLimiter = createLimiter({
  windowMs: 60 * 1000,
  max: 90,
  message: 'Too many music-provider requests. Please try again in a minute.',
  prefix: 'rate-limit:music:',
});
const adminLimiter = createLimiter({
  windowMs: 60 * 1000,
  max: 90,
  message: 'Too many administrative requests. Please try again in a minute.',
  prefix: 'rate-limit:admin:',
});

module.exports = {
  apiLimiter,
  authLimiter,
  aiLimiter,
  paymentLimiter,
  roomLimiter,
  musicLimiter,
  adminLimiter,
};
