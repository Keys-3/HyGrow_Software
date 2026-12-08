import { Router, json } from 'express';
import { createGrowthPrediction } from '../controllers/growthController.js';
import { createRedisRateLimit } from '../services/redisRateLimit.js';
import { HttpError } from '../utils/errors.js';
import { createChatHandler } from './chat.js';
import { createDiseaseDetection } from './disease.js';
import { recommendations } from '../services/chatGrounding.js';
import { text } from '../utils/validation.js';
import { workspaceAccount } from '../middleware/adminWorkspace.js';
import { warmDiseaseModel } from '../services/gradioService.js';
import { warmGrowthModel } from '../services/growthPrediction.js';

function requireGrowerTools(req, _res, next) {
  if (!['farmer', 'admin'].includes(req.user?.role) || req.user?.hygrowDevice) {
    throw new HttpError(403, 'A Farmer account is required to use AI tools.');
  }
  next();
}

export function createPostgresAiRouter({ authenticate, getRedis, providers = {}, workspaceAccess = (_req, _res, next) => next() }) {
  const router = Router();
  const limit = (scope, max) => createRedisRateLimit(getRedis, {
    scope: `ai-${scope}`, max, windowMs: 60_000, key: req => req.user.uid,
  });
  const chatWorkspace = [workspaceAccess, (req, _res, next) => {
    if (/^\/api\/chat\/workspace(?:\/|$)/i.test(req.path) && !req.workspaceAccount) {
      throw new HttpError(403, 'Select a farmer account to open this workspace.');
    }
    next();
  }];

  router.post('/api/ai/warm/:model', authenticate, requireGrowerTools, limit('model-warmup', 8), (req, res) => {
    const { model } = req.params;
    if (model !== 'disease' && model !== 'growth') throw new HttpError(404, 'Model not found.');
    const warm = model === 'disease' ? warmDiseaseModel : warmGrowthModel;
    void warm().catch(() => {});
    res.status(202).json({ success: true });
  });
  router.post('/api/disease-detect', authenticate, requireGrowerTools, limit('disease', 6),
    json({ limit: '7mb', strict: true }), createDiseaseDetection(providers.detectDisease));
  router.post('/growth', authenticate, requireGrowerTools, limit('growth', 10),
    json({ limit: '4kb', strict: true }), createGrowthPrediction(providers.predictGrowth));
  router.use(['/api/chat', '/chat'], (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  const { archive, retrieve } = providers.chat ?? {};
  if (archive) {
    router.get(['/api/chat/conversations', '/api/chat/workspace/conversations'], authenticate, requireGrowerTools, ...chatWorkspace, limit('chat-history', 30),
      async (req, res) => res.json({ conversations: await archive.list(workspaceAccount(req).uid) }));
    router.get(['/api/chat/conversations/:id', '/api/chat/workspace/conversations/:id'], authenticate, requireGrowerTools, ...chatWorkspace, limit('chat-history', 30), async (req, res) => {
      const turns = await archive.turns(workspaceAccount(req).uid, req.params.id);
      if (!turns.length) throw new HttpError(404, 'Conversation was not found.');
      res.json({ turns });
    });
    router.patch(['/api/chat/conversations/:id', '/api/chat/workspace/conversations/:id'], authenticate, requireGrowerTools,
      ...chatWorkspace, limit('chat-rename', 30), json({ limit: '1kb', strict: true }), async (req, res) => {
        const title = text(req.body?.title, 'conversation title', 80);
        res.json({ conversation: await archive.rename(workspaceAccount(req).uid, req.params.id, title) });
      });
    router.delete(['/api/chat/conversations/:id', '/api/chat/workspace/conversations/:id'], authenticate, requireGrowerTools, ...chatWorkspace, limit('chat-delete', 30), async (req, res) => {
      await archive.remove(workspaceAccount(req).uid, req.params.id);
      res.status(204).end();
    });
  }
  if (retrieve) {
    router.get(['/api/chat/suggestions', '/api/chat/workspace/suggestions'], authenticate, requireGrowerTools, ...chatWorkspace, limit('chat-history', 30), async (req, res) => {
      const context = await retrieve(workspaceAccount(req).uid, req.query.deviceId);
      res.json({ suggestions: recommendations(context) });
    });
  }
  router.post(['/api/chat', '/chat', '/api/chat/workspace'], authenticate, requireGrowerTools, ...chatWorkspace, limit('chat', 12),
    json({ limit: '512kb', strict: true }), createChatHandler(providers.chat));
  return router;
}
