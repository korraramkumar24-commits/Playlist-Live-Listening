/**
 * Pagination & Query Utility
 * Standardizes page/limit/sort extraction and metadata formatting
 */

/**
 * Extracts and sanitizes pagination parameters from Express request query
 * @param {object} query - req.query
 * @param {object} [defaults] - Optional defaults
 * @returns {{ page: number, limit: number, skip: number, sort: object }}
 */
const getPaginationOptions = (query = {}, defaults = {}) => {
  const page = Math.max(1, parseInt(query.page, 10) || defaults.defaultPage || 1);
  const limit = Math.min(
    defaults.maxLimit || 100,
    Math.max(1, parseInt(query.limit, 10) || defaults.defaultLimit || 20)
  );
  const skip = (page - 1) * limit;

  // Build sort object. Formats supported: "-createdAt", "createdAt:desc", "title:asc"
  let sort = { createdAt: -1 };
  if (query.sort) {
    if (typeof query.sort === 'string') {
      const parts = query.sort.split(':');
      if (parts.length === 2) {
        sort = { [parts[0]]: parts[1].toLowerCase() === 'asc' ? 1 : -1 };
      } else if (query.sort.startsWith('-')) {
        sort = { [query.sort.substring(1)]: -1 };
      } else {
        sort = { [query.sort]: 1 };
      }
    } else if (typeof query.sort === 'object') {
      sort = query.sort;
    }
  } else if (defaults.defaultSort) {
    sort = defaults.defaultSort;
  }

  return { page, limit, skip, sort };
};

/**
 * Formats standard pagination metadata
 * @param {number} totalCount - Total matching records in database
 * @param {number} page - Current page
 * @param {number} limit - Items per page
 * @returns {object} Standard pagination metadata
 */
const formatPaginationMeta = (totalCount, page, limit) => {
  const totalPages = Math.ceil(totalCount / limit) || 1;
  return {
    page,
    limit,
    totalCount,
    totalPages,
    hasNextPage: page < totalPages,
    hasPrevPage: page > 1,
  };
};

module.exports = {
  getPaginationOptions,
  formatPaginationMeta,
};
