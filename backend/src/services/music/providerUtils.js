const ApiError = require('../../utils/ApiError');

const fetchJson = async (url, options = {}) => {
  let response;
  try {
    response = await fetch(url, {
      ...options,
      signal: options.signal || AbortSignal.timeout(10000),
    });
  } catch (error) {
    throw new ApiError(502, `Music provider request failed: ${error.message}`);
  }

  const text = await response.text();
  let payload = {};
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      throw new ApiError(502, 'Music provider returned an invalid response.');
    }
  }

  if (!response.ok) {
    const message =
      payload.error?.message ||
      payload.error_description ||
      payload.message ||
      'Music provider request failed.';
    if (response.status === 429) {
      const error = ApiError.tooManyRequests(message);
      const retryAfter = Number(response.headers.get('retry-after'));
      if (Number.isFinite(retryAfter) && retryAfter > 0) error.retryAfterSeconds = retryAfter;
      throw error;
    }
    if (response.status === 404)
      throw ApiError.notFound('Track was not found at the music provider.');
    throw new ApiError(502, message);
  }

  return payload;
};

const toFormBody = (fields) => new URLSearchParams(fields).toString();

module.exports = { fetchJson, toFormBody };
