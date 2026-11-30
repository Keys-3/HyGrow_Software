import { Router, json } from 'express';
import { createGrowthPrediction } from '../controllers/growthController.js';
import { createRedisRateLimit } from '../services/redisRateLimit.js';
import { HttpError } from '../utils/errors.js';
import { createChatHandler } from './chat.js';
import { createDiseaseDetection } from './disease.js';

function requireFarmer(req, _res, next) {
  if (req.user?.role !== 'farmer' || req.user?.hygrowDevice) {
    throw new HttpError(403, 'A Farmer account is required to use AI tools.');
  }
  next();
}

export function createPostgresAiRouter({ authenticate, getRedis, providers = {} }) {
  const router = Router();
  const limit = (scope, max) => createRedisRateLimit(getRedis, {
    scope: `ai-${scope}`, max, windowMs: 60_000, key: req => req.user.uid,
  });

  router.post('/api/disease-detect', authenticate, requireFarmer, limit('disease', 6),
    json({ limit: '7mb', strict: true }), createDiseaseDetection(providers.detectDisease));
  router.post('/growth', authenticate, requireFarmer, limit('growth', 10),
    json({ limit: '4kb', strict: true }), createGrowthPrediction(providers.predictGrowth));
  router.post(['/api/chat', '/chat'], authenticate, requireFarmer, limit('chat', 12),
    json({ limit: '512kb', strict: true }), createChatHandler(providers.chat));
  return router;
}
