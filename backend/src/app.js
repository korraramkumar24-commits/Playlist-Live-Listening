const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');
const mongoSanitize = require('express-mongo-sanitize');
const env = require('./config/env');
const logger = require('./utils/logger');
const ApiResponse = require('./utils/ApiResponse');
const notFound = require('./middleware/notFound');
const errorHandler = require('./middleware/errorHandler');
const { apiLimiter } = require('./middleware/rateLimiter');
const { rejectDisallowedOrigin } = require('./config/corsPolicy');
const swaggerUi = require('swagger-ui-express');
const openapi = require('../docs/openapi.json');

// Initialize Express Application
const app = express();
app.disable('x-powered-by');

// Security HTTP headers
app.use(helmet());

// CORS is an explicit allowlist because credentials are enabled.
app.use(
  cors({
    origin: (origin, callback) =>
      rejectDisallowedOrigin(origin, callback, 'Blocked by CORS policy'),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
  })
);

// HTTP Request Logger (Piped directly to Winston logger stream)
if (env.NODE_ENV !== 'test') {
  app.use(morgan('combined', { stream: logger.stream }));
}

// Request Body Parsing with 10MB payload limit
app.use(
  express.json({
    limit: '10mb',
    verify: (req, _res, buffer) => {
      req.rawBody = Buffer.from(buffer);
    },
  })
);
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Sanitize MongoDB inputs against NoSQL query injection
app.use(
  mongoSanitize({
    allowDots: true,
    replaceWith: '_',
  })
);

// Apply general API rate limiter
app.use('/api', apiLimiter);

app.get('/api/docs/openapi.json', (_req, res) => res.json(openapi));
app.use('/api/docs', (req, res, next) => {
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'"
  );
  next();
});
app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openapi));

// Health check endpoint
app.get('/api/v1/health', (req, res) => {
  return ApiResponse.success(res, 'Live Listening-Party Platform API is online and healthy', {
    status: 'healthy',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    environment: env.NODE_ENV,
    memoryUsage: process.memoryUsage(),
  });
});

// Mounted API routes
app.use('/api/v1/auth', require('./routes/authRoutes'));
app.use('/api/v1/users', require('./routes/userRoutes'));
app.use('/api/v1/tracks', require('./routes/trackRoutes'));
app.use('/api/v1/music', require('./routes/musicRoutes'));
app.use('/api/v1/discover', require('./routes/discoveryRoutes'));
app.use('/api/v1/playlists', require('./routes/playlistRoutes'));
app.use('/api/v1/rooms', require('./routes/roomRoutes'));
app.use('/api/v1', require('./routes/paymentRoutes'));
app.use('/api/v1/analytics', require('./routes/analyticsRoutes'));
app.use('/api/v1/admin', require('./routes/adminRoutes'));
require('./services/ai/aiService').registerChatModerationFilter();
app.use('/api/v1/ai', require('./routes/aiRoutes'));

// 404 Handler for undefined routes
app.use(notFound);

// Centralized Error Handling Middleware
app.use(errorHandler);

module.exports = app;
