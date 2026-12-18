import { createHmac, timingSafeEqual } from 'node:crypto';
import { raw, Router } from 'express';

function matches(input, expected) {
  if (typeof input !== 'string') return false;
  const value = Buffer.from(input);
  const target = Buffer.from(expected);
  return value.length === target.length && timingSafeEqual(value, target);
}

const list = value => Array.isArray(value) ? value : [];

function* incomingTexts(payload, phoneNumberId) {
  if (payload?.object !== 'whatsapp_business_account') return;
  for (const entry of list(payload.entry)) {
    for (const change of list(entry?.changes)) {
      const value = change?.value;
      if (change?.field !== 'messages' || value?.messaging_product !== 'whatsapp' ||
          value.metadata?.phone_number_id !== phoneNumberId) continue;
      for (const message of list(value.messages)) {
        // A business-scoped user ID alone cannot establish control of a phone number.
        if (message?.type !== 'text' || typeof message.text?.body !== 'string' ||
            typeof message.from !== 'string' || !/^[1-9]\d{7,14}$/.test(message.from) ||
            typeof message.timestamp !== 'string' || !/^[1-9]\d{9}$/.test(message.timestamp)) continue;
        yield { from: '+' + message.from, text: message.text.body, timestamp: Number(message.timestamp) * 1000 };
      }
    }
  }
}

export function createWhatsAppWebhookRouter({ appSecret, verifyToken, phoneNumberId, receive }) {
  if (![appSecret, verifyToken, phoneNumberId].every(value => typeof value === 'string' && value.trim()) ||
      typeof receive !== 'function') return undefined;
  const router = Router();
  router.get('/', (req, res) => {
    const query = req.query;
    const challenge = query['hub.challenge'];
    if (query['hub.mode'] !== 'subscribe' || !matches(query['hub.verify_token'], verifyToken) ||
        typeof challenge !== 'string' || !challenge) return res.sendStatus(403);
    res.type('text/plain').send(challenge);
  });

  router.post('/', raw({ type: 'application/json', limit: '1mb', inflate: false }), async (req, res) => {
    if (!Buffer.isBuffer(req.body)) return res.sendStatus(400);
    const expected = 'sha256=' + createHmac('sha256', appSecret).update(req.body).digest('hex');
    if (!matches(req.get('X-Hub-Signature-256'), expected)) return res.sendStatus(403);
    let payload;
    try { payload = JSON.parse(req.body.toString('utf8')); }
    catch { return res.sendStatus(400); }
    try {
      for (const message of incomingTexts(payload, phoneNumberId)) await receive(message);
    } catch {
      // Let Meta retry without exposing message contents or internal errors.
      return res.sendStatus(503);
    }
    res.sendStatus(200);
  });
  return router;
}
