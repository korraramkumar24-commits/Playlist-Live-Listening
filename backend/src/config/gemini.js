const { GoogleGenAI } = require('@google/genai');
const env = require('./env');
const logger = require('../utils/logger');

let geminiClient = null;

if (env.NODE_ENV === 'test') {
  // Tests use deterministic fallback results and must not send requests to Gemini.
} else if (env.GEMINI_API_KEY) {
  try {
    geminiClient = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
    logger.info(`Google Gemini API client initialized with model: ${env.GEMINI_MODEL}`);
  } catch (err) {
    logger.warn(`Failed to initialize Google Gemini client: ${err.message}`);
  }
} else {
  logger.warn(
    'GEMINI_API_KEY not configured. AI DJ and smart recommendations will use smart fallback heuristics.'
  );
}

module.exports = {
  geminiClient,
  modelName: env.GEMINI_MODEL,
};
