const { validationResult } = require('express-validator');
const ApiError = require('../utils/ApiError');

/**
 * Validation middleware runner
 * Supports:
 * 1. Express-validator: array of validations -> validate([...validations])
 * 2. Zod schema: object with { body?, query?, params? } -> validate(schema)
 *
 * @param {Array|Object} schemaOrValidations
 */
const validate = (schemaOrValidations) => {
  // If array of express-validator middlewares
  if (Array.isArray(schemaOrValidations)) {
    return async (req, res, next) => {
      for (const validation of schemaOrValidations) {
        const result = await validation.run(req);
        if (result.errors.length) break;
      }

      const errors = validationResult(req);
      if (errors.isEmpty()) {
        return next();
      }

      const formattedErrors = errors.array().map((err) => ({
        field: err.path || err.param,
        message: err.msg,
        value: err.value,
      }));

      return next(new ApiError(400, 'Validation failed', formattedErrors));
    };
  }

  // If Zod Schema
  return (req, res, next) => {
    try {
      if (schemaOrValidations.params) {
        req.params = schemaOrValidations.params.parse(req.params);
      }
      if (schemaOrValidations.query) {
        req.query = schemaOrValidations.query.parse(req.query);
      }
      if (schemaOrValidations.body) {
        req.body = schemaOrValidations.body.parse(req.body);
      }
      return next();
    } catch (err) {
      if (err.errors) {
        const formatted = err.errors.map((e) => ({
          field: e.path.join('.'),
          message: e.message,
        }));
        return next(new ApiError(400, 'Validation failed', formatted));
      }
      return next(new ApiError(400, err.message));
    }
  };
};

module.exports = validate;
