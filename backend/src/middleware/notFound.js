const ApiError = require('../utils/ApiError');

/**
 * 404 Route Not Found Middleware
 */
const notFound = (req, res, next) => {
  next(new ApiError(404, `API endpoint not found: [${req.method}] ${req.originalUrl}`));
};

module.exports = notFound;
