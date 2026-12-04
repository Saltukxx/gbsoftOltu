// Load environment variables before any other module reads process.env
import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { createServer } from 'http';
import { Server } from 'socket.io';

// Import middleware
import { errorHandler } from '@/middleware/errorHandler';
import { requestLogger } from '@/middleware/logger';
import { authMiddleware } from '@/middleware/auth';
import { logger } from '@/services/logger';

// Import routes
import authRoutes from '@/routes/auth';
import shiftsRoutes from '@/routes/shifts';
import vehiclesRoutes, { telemetryRouter } from '@/routes/vehicles';
import messagesRoutes from '@/routes/messages';
import dashboardRoutes from '@/routes/dashboard';
import employeesRoutes from '@/routes/employees';
import tasksRoutes from '@/routes/tasks';
import usersRoutes from '@/routes/users';
import analysisRoutes from '@/routes/analysis';
import warehouseRoutes from '@/routes/warehouse';
import routeOptimizationRoutes from '@/routes/routes';

// Import services
import { initializeWebSocket } from '@/services/websocket';
import { initializeMQTT } from '@/services/mqtt';
import { initializeStorage } from '@/services/fileStorage';

// Import utils
import { validateEnvironment, getTrustProxySetting } from '@/utils/envValidation';

// Validate environment configuration
validateEnvironment();

const app: express.Express = express();
const server = createServer(app);

// Only trust X-Forwarded-* headers when explicitly configured (TRUST_PROXY)
app.set('trust proxy', getTrustProxySetting());

// Allowed origins: CORS_ORIGIN may be a comma separated list
const corsOrigins = (process.env.CORS_ORIGIN || 'http://localhost:3000')
  .split(',')
  .map(origin => origin.trim())
  .filter(Boolean);
const corsOrigin = corsOrigins.length === 1 ? corsOrigins[0] : corsOrigins;

// Initialize Socket.IO
const io = new Server(server, {
  cors: {
    origin: corsOrigin,
    credentials: true,
  },
});

// Security middleware
app.use(helmet());
app.use(cors({
  origin: corsOrigin,
  credentials: true,
  // Token rotation headers set by authMiddleware must be readable by the SPA
  exposedHeaders: ['X-New-Access-Token', 'X-New-Refresh-Token'],
}));

// Comprehensive Rate Limiting Configuration
const createRateLimiter = (windowMs: number, max: number, message: string) => {
  return rateLimit({
    windowMs,
    max,
    message: { error: message },
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => {
      // Skip rate limiting for health checks from internal monitoring
      return req.ip === '127.0.0.1' && req.path === '/health';
    },
  });
};

// Different rate limits for different endpoint types
// Limits are per IP; many municipal users can share one NAT address,
// so defaults are generous and can be overridden via env.
const strictLimiter = createRateLimiter(
  parseInt(process.env.RATE_LIMIT_WINDOW_MS || '900000', 10), // 15 minutes
  parseInt(process.env.RATE_LIMIT_STRICT_MAX || '300', 10), // 300 requests per 15 min
  'Rate limit exceeded for sensitive operations. Please try again later.'
);

const standardLimiter = createRateLimiter(
  parseInt(process.env.RATE_LIMIT_WINDOW_MS || '900000', 10), // 15 minutes
  parseInt(process.env.RATE_LIMIT_MAX_REQUESTS || '1000', 10), // 1000 requests per 15 min
  'Too many requests from this IP, please try again later.'
);

const healthCheckLimiter = createRateLimiter(
  60000, // 1 minute
  60, // 60 health checks per minute
  'Health check rate limit exceeded.'
);

// Note: Auth rate limiting is applied directly in auth routes, not globally
// This prevents double rate limiting

// Apply rate limiting to different endpoints
app.use('/health', healthCheckLimiter);
app.use('/api/shifts', strictLimiter); // Sensitive shift operations
app.use('/api/employees', strictLimiter); // Sensitive employee data
app.use('/api/', standardLimiter); // All other API routes

// Body parsing middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Request logging
app.use(requestLogger);

// CSRF: the API authenticates with Bearer tokens in the Authorization header
// (never cookies), so it is not exposed to CSRF and no CSRF token is needed.
// Kept for backward compatibility with clients that still fetch a token.
app.get('/csrf-token', (req, res) => {
  res.json({ success: true, csrfToken: null });
});

// Health check endpoint
app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'OK',
    timestamp: new Date().toISOString(),
    service: 'Oltu Municipality Backend API',
    version: '1.0.0',
  });
});

// Development-only utility endpoints
if (process.env.NODE_ENV !== 'production') {
  // Rate limit reset endpoint (development only)
  app.post('/dev/reset-rate-limit', (req, res) => {
    logger.info('Rate limit reset requested (dev only)', {
      ip: req.ip,
      userAgent: req.get('User-Agent')
    });
    
    // Note: express-rate-limit uses memory store by default
    // Restarting the server will clear all rate limits
    // This endpoint is informational - actual reset requires server restart
    res.json({
      success: true,
      message: 'Rate limits are stored in memory. Restart the server to reset them.',
      note: 'In development, rate limits reset automatically on server restart'
    });
  });
}

// API routes
app.use('/api/auth', authRoutes);
app.use('/api/shifts', authMiddleware, shiftsRoutes);
// Telemetry ingestion (API-key auth) must be mounted before the JWT-protected router
app.use('/api/vehicles', telemetryRouter);
app.use('/api/vehicles', authMiddleware, vehiclesRoutes);
app.use('/api/messages', authMiddleware, messagesRoutes);
app.use('/api/dashboard', authMiddleware, dashboardRoutes);
app.use('/api/employees', authMiddleware, employeesRoutes);
app.use('/api/tasks', authMiddleware, tasksRoutes);
app.use('/api/users', authMiddleware, usersRoutes);
app.use('/api/analysis', authMiddleware, analysisRoutes);
app.use('/api/warehouse', authMiddleware, warehouseRoutes);
app.use('/api/routes', authMiddleware, routeOptimizationRoutes);

// 404 handler
app.use('*', (req, res) => {
  res.status(404).json({
    error: 'Route not found',
    path: req.originalUrl,
  });
});

// Error handling middleware (must be last)
app.use(errorHandler);

// Initialize services
initializeWebSocket(io);
// MQTT initialization - non-blocking, app continues even if MQTT fails
initializeMQTT(io).catch(err => {
  logger.warn("MQTT connection failed - continuing without MQTT:", err.message);
  logger.info("Application will continue running, but vehicle telemetry features may be limited");
  // Don't exit - allow app to run without MQTT for development
});
initializeStorage().catch(err => {
  logger.error('Storage initialization failed:', err);
  if (process.env.NODE_ENV === 'production') {
    process.exit(1);
  }
  logger.warn('Continuing without local audio storage (development)');
});

export { app, server, io };