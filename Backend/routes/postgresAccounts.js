import { json, Router } from 'express';
import { createRateLimit } from '../middleware/rateLimit.js';

function bearer(req) {
  return /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(req.get('Authorization') || '')?.[1];
}

export function createPostgresAccountsRouter({ accounts, authLimits, recovery, recoveryLimits = {}, access }) {
  const router = Router();
  const session = access?.session ?? (value => value);
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.use(json({ limit: '16kb', strict: true }));
  const registrationLimits = authLimits ?? [createRateLimit({ max: 10, windowMs: 300000 })];
  const loginLimits = authLimits ?? [createRateLimit({ max: 30, windowMs: 300000 })];
  router.post('/register', ...registrationLimits, async (req, res) => {
    const registration = await accounts.register(req.body);
    res.status(201).json(await session(registration));
    if (recovery?.available) {
      void recovery.requestVerification(registration.token)
        .catch(() => console.warn('Could not deliver the HyGrow sign-in email verification.'));
    }
  });
  router.post('/login', ...loginLimits, async (req, res) => {
    res.json(await session(await accounts.login(req.body)));
  });
  router.post('/logout', async (req, res) => {
    await accounts.logout(bearer(req));
    res.json({ success: true });
  });
  router.get('/', async (req, res) => res.json(await session({ user: await accounts.verifyToken(bearer(req)) })));
  router.patch('/', async (req, res) => res.json({ user: await accounts.update(bearer(req), req.body) }));
  router.patch('/password', ...loginLimits.slice(0, 1), async (req, res) =>
    res.json({ user: await accounts.changePassword(bearer(req), req.body) }));
  router.patch('/addresses', ...(access ? [access.authenticate] : []), async (req, res) =>
    res.json({ user: await accounts.saveAddresses(bearer(req), req.body) }));
  router.patch('/preferences', async (req, res) => res.json({ user: await accounts.updatePreferences(bearer(req), req.body) }));
  if (recovery) {
    const verificationLimit = recoveryLimits.verify ?? createRateLimit({ max: 15 });
    const contactLimit = recoveryLimits.contact ?? createRateLimit({ max: 15 });
    const confirmLimit = recoveryLimits.confirm ?? createRateLimit({ max: 15 });
    const codeLimit = recoveryLimits.code ?? createRateLimit({ max: 15 });
    const phoneVerificationLimit = recoveryLimits.phoneVerification ?? createRateLimit({ max: 20 });
    const resetLimits = recoveryLimits.reset ?? [createRateLimit({ max: 10 })];
    router.post('/recovery/request', ...resetLimits, (req, res) => {
      res.status(202).json({ success: true });
      void recovery.requestReset(req.body).catch(() => console.warn('Could not deliver a HyGrow password reset link.'));
    });
    router.post('/recovery/confirm', confirmLimit, async (req, res) =>
      res.json(await recovery.confirm(req.body)));
    router.get('/password/reset-code', async (req, res) =>
      res.json({ methods: await recovery.resetCodeMethods(bearer(req)) }));
    router.post('/password/reset-code', codeLimit, async (req, res) => {
      await recovery.requestResetCode(bearer(req), req.body);
      res.status(202).json({ success: true });
    });
    router.post('/password/reset-code/confirm', confirmLimit, async (req, res) =>
      res.json(await recovery.confirmResetCode(bearer(req), req.body)));
    router.post('/email/verify', verificationLimit, async (req, res) =>
      res.json(await recovery.requestVerification(bearer(req))));
    router.post('/email/change', contactLimit, async (req, res) => {
      await recovery.requestEmailChange(bearer(req), req.body);
      res.status(202).json({ success: true });
    });
    router.patch('/phone', contactLimit, async (req, res) =>
      res.json(await session({ user: await recovery.changePhone(bearer(req), req.body) })));
    router.get('/phone/verify', async (req, res) => res.json({ contact: await recovery.phoneStatus(bearer(req)) }));
    router.post('/phone/verify', phoneVerificationLimit, async (req, res) =>
      res.json({ contact: await recovery.phoneStatus(bearer(req), req.body ?? {}) }));
  }
  return router;
}
