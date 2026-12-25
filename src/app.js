import express from 'express';
import cors from 'cors';
import authRoutes from './routes/authRoutes.js';
import qrRoutes from './routes/qrRoutes.js';
import dashboardRoutes from './routes/dashboardRoutes.js';
import publicQrRoutes from './routes/publicQrRoutes.js';
import {
  errorHandler,
  notFoundHandler,
} from './middleware/errorMiddleware.js';
import { testDatabaseConnection } from './config/db.js';

const app = express();

const allowedOrigins = (process.env.FRONTEND_URL || 'http://localhost:5174')
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const LOCAL_DEV_ORIGIN_REGEX = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;

app.use(
  cors({
    origin(origin, callback) {
      // Allow non-browser clients (curl/tests)
      if (!origin) return callback(null, true);

      const normalizedOrigin = origin.replace(/\/+$/, '');
      if (allowedOrigins.includes(normalizedOrigin)) {
        return callback(null, true);
      }

      // In local development, allow any localhost / 127.0.0.1 port (e.g. 5173, 5174, 5175)
      if (
        process.env.NODE_ENV !== 'production' &&
        LOCAL_DEV_ORIGIN_REGEX.test(normalizedOrigin)
      ) {
        return callback(null, true);
      }

      return callback(new Error('Not allowed by CORS'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Verification-Token',
      'Accept',
    ],
    exposedHeaders: ['Content-Disposition'],
  })
);

app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

// Health check
app.get('/api/health', async (_req, res) => {
  try {
    await testDatabaseConnection();
    return res.json({
      status: 'ok',
      service: 'premier-bank-qr-backend',
      database: 'connected',
      timestamp: new Date().toISOString(),
    });
  } catch {
    return res.status(503).json({
      status: 'error',
      service: 'premier-bank-qr-backend',
      database: 'disconnected',
      timestamp: new Date().toISOString(),
    });
  }
});

// Mount API routes
app.use('/api/auth', authRoutes);
app.use('/api/qr', qrRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/public', publicQrRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
