import { json, Router } from 'express';
import { createRateLimit } from '../middleware/rateLimit.js';

const bearer = req => /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(req.get('Authorization') || '')?.[1];

export function createPostgresGoogleAccountsRouter({ google, authLimits, access }) {
  const router = Router();
  const session = access?.session ?? (value => value);
  router.use('/google', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  }, json({ limit: '16kb', strict: true }));
  const limits = authLimits ?? [createRateLimit({ max: 30, windowMs: 300000 })];
  router.get('/google', ...limits, async (req, res) => res.json(await google.challenge()));
  router.post('/google', ...limits, async (req, res) => res.json(await session(await google.signIn(req.body))));
  router.post('/google/mobile/authorize', ...limits, async (req, res) => res.json(await google.authorizeMobile(req.body)));
  router.post('/google/mobile/redeem', ...limits, async (req, res) => res.json(await session(await google.redeemMobile(req.body))));
  router.post('/google/link', ...limits, async (req, res) => res.json({ user: await google.link(bearer(req), req.body) }));
  router.delete('/google/link', ...limits, async (req, res) => res.json({ user: await google.unlink(bearer(req)) }));
  router.post('/google/password', ...limits, async (req, res) =>
    res.json({ user: await google.setPassword(bearer(req), req.body) }));
  router.post('/google/reauthenticate', ...limits, async (req, res) => {
    await google.reauthenticate(bearer(req), req.body);
    res.json({ success: true });
  });
  return router;
}
