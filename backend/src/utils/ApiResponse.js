/**
 * Standardized JSON API Response
 * Formats every outgoing response consistently: { success, message, data, meta? }
 */
class ApiResponse {
  /**
   * @param {number} statusCode - HTTP status code
   * @param {string} message - Human-readable success message
   * @param {any} [data=null] - Payload object or array
   * @param {object} [meta=null] - Optional pagination or metadata
   */
  constructor(statusCode, message = 'Success', data = null, meta = null) {
    this.statusCode = statusCode;
    this.success = statusCode >= 200 && statusCode < 400;
    this.message = message;
    if (data !== null && data !== undefined) {
      this.data = data;
    } else {
      this.data = null;
    }
    if (meta) {
      this.meta = meta;
    }
  }

  /**
   * Send response using Express res object
   * @param {import('express').Response} res
   */
  send(res) {
    const payload = {
      success: this.success,
      message: this.message,
      data: this.data,
    };
    if (this.meta) {
      payload.meta = this.meta;
    }
    return res.status(this.statusCode).json(payload);
  }

  // Pre-configured helper senders
  static success(
    res,
    message = 'Operation successful',
    data = null,
    meta = null,
    statusCode = 200
  ) {
    return new ApiResponse(statusCode, message, data, meta).send(res);
  }

  static created(res, message = 'Resource created successfully', data = null, meta = null) {
    return new ApiResponse(201, message, data, meta).send(res);
  }

  static noContent(res) {
    return res.status(204).send();
  }
}

module.exports = ApiResponse;
