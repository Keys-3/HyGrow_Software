import express from 'express';
import cors from 'cors';
import { createRedisRateLimit } from './services/redisRateLimit.js';
import { errorHandler } from './utils/errors.js';

export function createCoolifyApp(runtime, {
  accountRouter, googleRouter, deviceRouter, aiRouter, marketplaceRouter, contactRouter,
  notificationRouter, whatsappWebhookRouter, adminRouter, telemetryArchive, origins = process.env.ALLOWED_ORIGINS,
  behindCoolifyProxy = false,
} = {}) {
  const app = express();
  const allowedOrigins = new Set((origins || '').split(',').map(value => value.trim()).filter(Boolean));
  app.disable('x-powered-by');
  // The private production API is reached through Nginx and the Coolify ingress.
  if (behindCoolifyProxy) app.set('trust proxy', 2);
  app.use(cors({
    origin(origin, callback) { callback(null, !origin || allowedOrigins.has(origin)); },
    allowedHeaders: ['Authorization', 'Content-Type', 'X-HyGrow-Account'],
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  }));
  app.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.get('/', (_req, res) => res.json({ success: true, service: 'HyGrow API' }));
  app.get('/readyz', async (_req, res) => {
    const [readiness, mongo] = await Promise.all([runtime.checkReadiness(), telemetryArchive?.checkReadiness()]);
    res.status(readiness.ready ? 200 : 503).json(mongo === undefined ? readiness : { ...readiness, mongo });
  });
  if (whatsappWebhookRouter) app.use('/api/whatsapp/webhook', whatsappWebhookRouter);
  if (notificationRouter) app.use('/api/account/notifications', express.json({ limit: '4kb', strict: true }), notificationRouter);
  if (googleRouter) app.use('/api/account', googleRouter);
  if (adminRouter) app.use('/api/account/admin', adminRouter);
  if (accountRouter) app.use('/api/account', accountRouter);
  if (deviceRouter) {
    const deviceJson = express.json({ limit: '64kb', strict: true });
    app.use('/api/device-setup', (req, res, next) => {
      // The observation route authenticates the account before accepting a larger photo body.
      if ((req.method === 'POST' && /^\/devices\/[^/]+\/cycles\/[^/]+\/observations\/?$/i.test(req.path)) ||
          (req.method === 'PATCH' && /^\/devices\/[^/]+\/cycles\/[^/]+\/observations\/[^/]+\/?$/i.test(req.path))) return next();
      return deviceJson(req, res, next);
    }, deviceRouter);
  }
  if (aiRouter) app.use(aiRouter);
  if (marketplaceRouter) app.use('/api/marketplace', marketplaceRouter);
  if (contactRouter) app.use(contactRouter);
  app.use('/api', (_req, res) => res.status(404).json({
    success: false, message: 'API endpoint not found.',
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
