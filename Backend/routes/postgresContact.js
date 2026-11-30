import { json, Router } from 'express';
import { createContactRouter } from './email.js';
import { createRedisRateLimit } from '../services/redisRateLimit.js';

export function createPostgresContactRouter({ getRedis, getTransport, supportEmail }) {
  const router = Router();
  const path = '/api/contact';
  router.post(path, createRedisRateLimit(getRedis, { scope: 'support-contact', max: 5, windowMs: 3600000 }));
  router.use(path, json({ limit: '7mb', strict: true }), createContactRouter({ getTransport, supportEmail }));
  return router;
}
