const ApiError = require('../utils/ApiError');
const logger = require('../utils/logger');
const env = require('../config/env');

/**
 * Central Error Handling Middleware
 * Catches all operational and unexpected errors, maps them to standard format
 */
const errorHandler = (err, req, res, _next) => {
  let error = err;

  // If not an instance of ApiError, transform standard error types
  if (!(error instanceof ApiError)) {
    const statusCode = error.statusCode || (error.name === 'ValidationError' ? 400 : 500);
    let message = error.message || 'Internal Server Error';
    let errors = error.errors || [];

    // Mongoose duplicate key error (code 11000)
    if (error.code === 11000) {
      const field = Object.keys(error.keyValue || {})[0] || 'field';
      message = `Duplicate value entered for ${field}. Please use another value.`;
      error = new ApiError(409, message, [{ field, message }]);
    }
    // Mongoose Validation Error
    else if (error.name === 'ValidationError') {
      const extractedErrors = Object.values(error.errors || {}).map((e) => ({
        field: e.path,
        message: e.message,
      }));
      message = 'Validation failed on submitted payload';
      error = new ApiError(400, message, extractedErrors);
    }
    // Mongoose CastError (e.g. invalid ObjectId)
    else if (error.name === 'CastError') {
      message = `Invalid format for resource parameter: ${error.path} (${error.value})`;
      error = new ApiError(400, message, [{ path: error.path, value: error.value }]);
    }
    // JWT verification errors
    else if (error.name === 'JsonWebTokenError') {
      message = 'Invalid authentication token. Please log in again.';
      error = new ApiError(401, message);
    }
    // JWT expired error
    else if (error.name === 'TokenExpiredError') {
      message = 'Authentication token expired. Please refresh your session.';
      error = new ApiError(401, message);
    }
    // Fallback for unhandled unexpected errors
    else {
      error = new ApiError(statusCode, message, errors, err.stack);
    }
  }

  // Log error details (error logs only in non-test environment to keep test output clean)
  if (env.NODE_ENV !== 'test') {
    if (error.statusCode >= 500) {
      logger.error(`[Unhandled Server Error] ${error.message}`, {
        url: req.originalUrl,
        method: req.method,
        ip: req.ip,
        stack: error.stack,
      });
    } else {
      logger.warn(
        `[Client Operational Error ${error.statusCode}] ${error.message} - ${req.method} ${req.originalUrl}`
      );
    }
  }

  // Consistent response format
  const responsePayload = {
    success: false,
    message: error.message,
    data: null,
    errors: error.errors && error.errors.length > 0 ? error.errors : undefined,
  };

  // Include stack trace only in development
  if (env.NODE_ENV === 'development') {
    responsePayload.stack = error.stack;
  }

  if (error.retryAfterSeconds) {
    res.set('Retry-After', String(error.retryAfterSeconds));
  }

  return res.status(error.statusCode).json(responsePayload);
};

module.exports = errorHandler;
