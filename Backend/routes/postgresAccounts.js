import { json, Router } from 'express';
import { createRateLimit } from '../middleware/rateLimit.js';

function bearer(req) {
  return /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(req.get('Authorization') || '')?.[1];
}

export function createPostgresAccountsRouter({ accounts, authLimits }) {
  const router = Router();
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.use(json({ limit: '16kb', strict: true }));
  const registrationLimits = authLimits ?? [createRateLimit({ max: 10, windowMs: 300000 })];
  const loginLimits = authLimits ?? [createRateLimit({ max: 30, windowMs: 300000 })];
  router.post('/register', ...registrationLimits, async (req, res) => {
    res.status(201).json(await accounts.register(req.body));
  });
  router.post('/login', ...loginLimits, async (req, res) => {
    res.json(await accounts.login(req.body));
  });
  router.post('/logout', async (req, res) => {
    await accounts.logout(bearer(req));
    res.json({ success: true });
  });
  router.get('/', async (req, res) => res.json({ user: await accounts.verifyToken(bearer(req)) }));
  router.patch('/', async (req, res) => res.json({ user: await accounts.update(bearer(req), req.body) }));
  router.patch('/password', ...loginLimits.slice(0, 1), async (req, res) =>
    res.json({ user: await accounts.changePassword(bearer(req), req.body) }));
  router.patch('/preferences', async (req, res) => res.json({ user: await accounts.updatePreferences(bearer(req), req.body) }));
  return router;
}
