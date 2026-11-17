/**
 * Asynchronous Controller Wrapper
 * Eliminates repetitive try-catch blocks and forwards rejected promises to Express next()
 * @param {Function} fn - Async controller function
 * @returns {Function} Express route handler
 */
const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

module.exports = asyncHandler;
