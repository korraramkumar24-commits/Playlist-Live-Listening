const dotenv = require('dotenv');
const path = require('path');
const { z } = require('zod');

// Load environment variables from .env file
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535),
  MONGO_URI: z
    .string()
    .min(1, 'MONGO_URI is required')
    .regex(/^mongodb(\+srv)?:\/\//, 'MONGO_URI must be a MongoDB connection URI'),

  // JWT Secrets
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),

  // Client CORS & URL
  CLIENT_URL: z.string().url('CLIENT_URL must be a valid URL'),
  CORS_ORIGIN: z.string().default(''),

  // Google Gemini AI
  GEMINI_API_KEY: z.string().default(''),
  GEMINI_MODEL: z.string().min(1, 'GEMINI_MODEL is required'),

  // Spotify OAuth is optional; iTunes remains available as the no-auth provider.
  SPOTIFY_CLIENT_ID: z.string().default(''),
  SPOTIFY_CLIENT_SECRET: z.string().default(''),
  SPOTIFY_REDIRECT_URI: z
    .string()
    .url()
    .default('http://localhost:5173/connect/callback/spotify'),
  MUSIC_DEFAULT_PROVIDER: z.enum(['spotify', 'itunes']).default('itunes'),

  // Payment providers (Razorpay test keys are required only when payment actions are used)
  PAYMENT_PROVIDER: z.enum(['razorpay', 'stripe']).default('razorpay'),
  RAZORPAY_KEY_ID: z.string().default(''),
  RAZORPAY_KEY_SECRET: z.string().default(''),
  RAZORPAY_WEBHOOK_SECRET: z.string().default(''),
  TIP_MIN_AMOUNT_PAISE: z.coerce.number().int().positive().default(100),
  TIP_MAX_AMOUNT_PAISE: z.coerce.number().int().positive().default(100000),
  PAYOUT_MIN_AMOUNT_PAISE: z.coerce.number().int().positive().default(10000),
  PLATFORM_FEE_PERCENT: z.coerce.number().min(0).max(100).default(10),

  // Legacy Stripe keys remain optional for deployments migrating from the earlier foundation.
  STRIPE_SECRET_KEY: z.string().default(''),
  STRIPE_WEBHOOK_SECRET: z.string().default(''),

  // Data Encryption Key (for OAuth tokens in MusicConnection)
  ENCRYPTION_KEY: z
    .string()
    .regex(/^[a-fA-F0-9]{64}$/, 'ENCRYPTION_KEY must be 64 hexadecimal characters'),

  // Rate Limiting
  RATE_LIMIT_WINDOW_MS: z.coerce.number().default(15 * 60 * 1000),
  RATE_LIMIT_MAX: z.coerce.number().default(300),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().default(20),

  // Socket.io
  SOCKET_PING_TIMEOUT: z.coerce.number().default(20000),
  SOCKET_PING_INTERVAL: z.coerce.number().default(25000),
  SOCKET_EVENT_WINDOW_MS: z.coerce.number().int().positive().default(10000),
  SOCKET_EVENT_MAX: z.coerce.number().int().positive().default(100),

  // Optional shared Socket.IO adapter and distributed rate-limit storage
  REDIS_URL: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().url().optional()
  ),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid or missing environment variables:');
  parsed.error.issues.forEach((issue) => {
    console.error(` - [${issue.path.join('.')}] ${issue.message}`);
  });
  process.exit(1);
}

module.exports = parsed.data;
