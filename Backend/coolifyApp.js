import express from 'express';
import cors from 'cors';
import { createRedisRateLimit } from './services/redisRateLimit.js';
import { errorHandler } from './utils/errors.js';

export function createCoolifyApp(runtime, { accountRouter, googleRouter, deviceRouter, aiRouter, marketplaceRouter, contactRouter, origins = process.env.ALLOWED_ORIGINS } = {}) {
  const app = express();
  const allowedOrigins = new Set((origins || '').split(',').map(value => value.trim()).filter(Boolean));
  app.disable('x-powered-by');
  app.use(cors({
    origin(origin, callback) { callback(null, !origin || allowedOrigins.has(origin)); },
    allowedHeaders: ['Authorization', 'Content-Type'],
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  }));
  app.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.get('/', (_req, res) => res.json({ success: true, service: 'HyGrow API' }));
  app.get('/readyz', async (_req, res) => {
    const readiness = await runtime.checkReadiness();
    res.status(readiness.ready ? 200 : 503).json(readiness);
  });
  if (accountRouter) {
    app.use('/api/account', express.json({ limit: '16kb', strict: true }), accountRouter);
  }
  if (googleRouter) app.use('/api/account', googleRouter);
  if (deviceRouter) {
    app.use('/api/device-setup', express.json({ limit: '64kb', strict: true }), deviceRouter);
  }
  if (aiRouter) app.use(aiRouter);
  if (marketplaceRouter) app.use('/api/marketplace', marketplaceRouter);
  if (contactRouter) app.use(contactRouter);
  app.use('/api', (_req, res) => res.status(503).json({
    success: false, message: 'This feature is not available on the Coolify deployment yet.',
  }));
  app.use(errorHandler);
  return app;
}

export function coolifyAuthLimits(runtime) {
  const perNetwork = createRedisRateLimit(runtime.getRedis, { scope: 'auth', max: 100, windowMs: 60_000 });
  const perEmail = createRedisRateLimit(runtime.getRedis, {
    scope: 'auth-email', max: 8, windowMs: 15 * 60_000,
    key: req => typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : 'missing-email',
  });
  return [perNetwork, perEmail];
}
