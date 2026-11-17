const { geminiClient, modelName } = require('../../config/gemini');
const logger = require('../../utils/logger');

const REQUEST_TIMEOUT_MS = 15_000;
const MAX_RETRIES = 2;
let client = geminiClient;

const delay = (duration) => new Promise((resolve) => setTimeout(resolve, duration));

const logUsage = (operation, response) => {
  const usage = response?.usageMetadata;
  if (!usage) return;
  logger.info('Gemini token usage', {
    operation,
    model: modelName,
    promptTokenCount: usage.promptTokenCount || 0,
    candidatesTokenCount: usage.candidatesTokenCount || 0,
    totalTokenCount: usage.totalTokenCount || 0,
  });
};

const configFor = (config = {}) => ({
  ...config,
  httpOptions: {
    ...config.httpOptions,
    timeout: REQUEST_TIMEOUT_MS,
    retryOptions: {
      attempts: 1,
      initialDelay: 500,
      maxDelay: 3000,
      backoffFactor: 2,
    },
  },
  safetySettings: config.safetySettings || [
    { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
    { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
    { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
    { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
  ],
});

const generate = async ({ operation, systemInstruction, prompt, json = false, responseSchema }) => {
  if (!client) throw new Error('Gemini AI is unavailable.');
  let lastError;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    try {
      const response = await client.models.generateContent({
        model: modelName,
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        config: configFor({
          systemInstruction,
          temperature: json ? 0.4 : 0.7,
          ...(json ? { responseMimeType: 'application/json' } : {}),
          ...(responseSchema ? { responseSchema } : {}),
        }),
      });
      logUsage(operation, response);
      const text = response.text?.trim();
      if (!text) throw new Error('Gemini returned an empty response.');
      return text;
    } catch (error) {
      lastError = error;
      if (attempt < MAX_RETRIES) await delay(250 * 2 ** attempt);
    }
  }
  throw lastError;
};

const generateJson = async (options) => {
  const text = await generate({ ...options, json: true });
  try {
    return JSON.parse(text);
  } catch (error) {
    logger.warn(`Gemini returned invalid JSON for ${options.operation}: ${error.message}`);
    throw new Error('Gemini returned invalid structured output.');
  }
};

async function* stream({ operation, systemInstruction, prompt }) {
  if (!client) throw new Error('Gemini AI is unavailable.');
  let lastError;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    let yieldedContent = false;
    try {
      const streamResponse = await client.models.generateContentStream({
        model: modelName,
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        config: configFor({ systemInstruction, temperature: 0.7, abortSignal: controller.signal }),
      });
      for await (const chunk of streamResponse) {
        if (chunk.text) {
          yieldedContent = true;
          yield chunk.text;
        }
        if (chunk.usageMetadata) logUsage(operation, chunk);
      }
      return;
    } catch (error) {
      lastError = error;
      if (yieldedContent || attempt === MAX_RETRIES) throw error;
      await delay(250 * 2 ** attempt);
    } finally {
      clearTimeout(timeout);
    }
  }
  throw lastError;
}

const setClientForTests = (testClient) => {
  client = testClient || geminiClient;
};

module.exports = { generate, generateJson, stream, setClientForTests, modelName };
