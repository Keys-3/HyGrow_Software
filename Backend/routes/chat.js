import express from 'express';
import { requireAuth } from '../middleware/auth.js';
import { text } from '../utils/validation.js';
import { HttpError } from '../utils/errors.js';

const providerReasons = new Set(['ACCESS_TOKEN_TYPE_UNSUPPORTED', 'API_KEY_INVALID', 'API_KEY_SERVICE_BLOCKED',
  'API_KEY_HTTP_REFERRER_BLOCKED', 'API_KEY_IP_ADDRESS_BLOCKED', 'SERVICE_DISABLED', 'RATE_LIMIT_EXCEEDED']);

export function createChatHandler(deps = {}) {
  const warn = deps.warn || console.warn;
  return async (req, res) => {
    const message = text(req.body?.message, 'message', 4000);
    const history = req.body?.history ?? [];
    if (!Array.isArray(history) || history.length > 20) throw new HttpError(400, 'Chat history may contain at most 20 messages.');
    const contents = history.map((entry, index) => {
      if (!entry || !['user', 'model'].includes(entry.role) || entry.role !== (index % 2 ? 'model' : 'user')) throw new HttpError(400, 'Invalid chat history.');
      return { role: entry.role, parts: [{ text: text(entry.text, 'history message', 4000) }] };
    });
    if (contents.length % 2) throw new HttpError(400, 'Chat history must end with a model reply.');
    const apiKey = (deps.apiKey || (() => process.env.GEMINI_API_KEY))();
    const model = (deps.model || (() => process.env.GEMINI_MODEL))();
    if (!apiKey || !model || !/^[A-Za-z0-9._-]+$/.test(model)) {
      warn('[chat] Missing or invalid Gemini configuration.');
      throw new HttpError(503, 'Chat is not configured.');
    }
    contents.push({ role: 'user', parts: [{ text: message }] });
    let response, payload;
    try {
      response = await (deps.fetch || fetch)(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        signal: AbortSignal.timeout(30000), body: JSON.stringify({ contents,
          systemInstruction: { parts: [{ text: 'You are HyGrow, a helpful hydroponic farming assistant. Give clear, practical answers. Ask for missing growing conditions and recommend confirming plant diagnoses before treatment.' }] },
          generationConfig: { maxOutputTokens: 1500 } }),
      });
      payload = await response.json().catch(() => null);
    } catch {
      warn('[chat] Gemini request could not complete.');
      throw new HttpError(502, 'Chat is temporarily unavailable. Please try again later.');
    }
    if (!response.ok) {
      const details = payload?.error?.details;
      const reason = Array.isArray(details) ? details.find(detail => providerReasons.has(detail?.reason))?.reason : undefined;
      warn('[chat] Gemini request rejected.', { status: response.status, ...(reason && { reason }) });
      throw new HttpError(502, 'Chat is temporarily unavailable. Please try again later.');
    }
    const parts = payload?.candidates?.[0]?.content?.parts;
    const reply = Array.isArray(parts) && parts.filter(part => !part?.thought && typeof part?.text === 'string').map(part => part.text).join('').trim();
    if (!reply) {
      warn('[chat] Gemini response did not contain an answer.');
      throw new HttpError(502, 'Chat is temporarily unavailable. Please try again later.');
    }
    res.json({ success: true, reply });
  };
}

export function createChatRouter(deps = {}) {
  const router = express.Router();
  router.use(deps.authenticate || requireAuth);
  router.post('/', createChatHandler(deps));
  return router;
}
export default createChatRouter();
