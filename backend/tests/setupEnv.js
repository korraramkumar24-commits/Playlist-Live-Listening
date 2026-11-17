// Supply isolated non-production credentials so required startup validation runs in tests.
const testEnv = {
  PORT: '5000',
  MONGO_URI: 'mongodb://localhost:27017/playlist_jam_test',
  JWT_ACCESS_SECRET: 'test_access_secret_only_for_automated_tests',
  JWT_REFRESH_SECRET: 'test_refresh_secret_only_for_automated_tests',
  CLIENT_URL: 'http://localhost:3000',
  GEMINI_API_KEY: 'test-gemini-api-key',
  GEMINI_MODEL: 'test-model',
  SPOTIFY_CLIENT_ID: 'test-spotify-client-id',
  SPOTIFY_CLIENT_SECRET: 'test-spotify-client-secret',
  SPOTIFY_REDIRECT_URI: 'http://localhost:5000/api/v1/music/callback/spotify',
  MUSIC_DEFAULT_PROVIDER: 'itunes',
  STRIPE_SECRET_KEY: 'test-stripe-secret-key',
  STRIPE_WEBHOOK_SECRET: 'test-stripe-webhook-secret',
  PAYMENT_PROVIDER: 'razorpay',
  RAZORPAY_KEY_ID: 'rzp_test_key_id',
  RAZORPAY_KEY_SECRET: 'test_razorpay_key_secret',
  RAZORPAY_WEBHOOK_SECRET: 'test_razorpay_webhook_secret',
  ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
};

for (const [name, value] of Object.entries(testEnv)) {
  process.env[name] = value;
}
