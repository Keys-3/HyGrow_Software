import { Router, json } from 'express';
import { createGrowthPrediction } from '../controllers/growthController.js';
import { createRedisRateLimit } from '../services/redisRateLimit.js';
import { HttpError } from '../utils/errors.js';
import { createChatHandler } from './chat.js';
import { createDiseaseDetection } from './disease.js';
import { recommendations } from '../services/chatGrounding.js';

function requireGrowerTools(req, _res, next) {
  if (!['farmer', 'admin'].includes(req.user?.role) || req.user?.hygrowDevice) {
    throw new HttpError(403, 'A Farmer account is required to use AI tools.');
  }
  next();
}

export function createPostgresAiRouter({ authenticate, getRedis, providers = {} }) {
  const router = Router();
  const limit = (scope, max) => createRedisRateLimit(getRedis, {
    scope: `ai-${scope}`, max, windowMs: 60_000, key: req => req.user.uid,
  });

  router.post('/api/disease-detect', authenticate, requireGrowerTools, limit('disease', 6),
    json({ limit: '7mb', strict: true }), createDiseaseDetection(providers.detectDisease));
  router.post('/growth', authenticate, requireGrowerTools, limit('growth', 10),
    json({ limit: '4kb', strict: true }), createGrowthPrediction(providers.predictGrowth));
  router.use(['/api/chat', '/chat'], (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  const { archive, retrieve } = providers.chat ?? {};
  if (archive) {
    router.get('/api/chat/conversations', authenticate, requireGrowerTools, limit('chat-history', 30),
      async (req, res) => res.json({ conversations: await archive.list(req.user.uid) }));
    router.get('/api/chat/conversations/:id', authenticate, requireGrowerTools, limit('chat-history', 30), async (req, res) => {
      const turns = await archive.turns(req.user.uid, req.params.id);
      if (!turns.length) throw new HttpError(404, 'Conversation was not found.');
      res.json({ turns });
    });
    router.delete('/api/chat/conversations/:id', authenticate, requireGrowerTools, limit('chat-delete', 30), async (req, res) => {
      await archive.remove(req.user.uid, req.params.id);
      res.status(204).end();
    });
  }
  if (retrieve) {
    router.get('/api/chat/suggestions', authenticate, requireGrowerTools, limit('chat-history', 30), async (req, res) => {
      const context = await retrieve(req.user.uid, req.query.deviceId);
      res.json({ suggestions: recommendations(context) });
    });
  }
  router.post(['/api/chat', '/chat'], authenticate, requireGrowerTools, limit('chat', 12),
    json({ limit: '512kb', strict: true }), createChatHandler(providers.chat));
  return router;
}
