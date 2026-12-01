import { Router } from 'express';
import { createRedisRateLimit } from '../services/redisRateLimit.js';
import { HttpError } from '../utils/errors.js';

export function createSensorNotificationsRouter({ authenticate, notifications, getRedis }) {
  const router = Router();
  router.use(authenticate, (req, _res, next) => {
    if (req.user.role !== 'farmer') throw new HttpError(403, 'Sensor notifications require a farmer account.');
    next();
  });
  router.get('/', async (req, res) => res.json(await notifications.settings(req.user)));
  router.patch('/', async (req, res) => res.json(await notifications.save(req.user, req.body)));
  const verificationLimit = createRedisRateLimit(getRedis, {
    scope: 'notification-verification', max: 20, windowMs: 60 * 60_000, key: req => req.user.uid,
  });
  const networkLimit = createRedisRateLimit(getRedis, { scope: 'notification-verification-ip', max: 40, windowMs: 60 * 60_000 });
  router.post('/:channel/verify', verificationLimit, networkLimit, async (req, res) =>
    res.json(await notifications.verify(req.user, req.params.channel, req.body?.code)));
  return router;
}
