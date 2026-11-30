import test from 'node:test';
import assert from 'node:assert/strict';
import { request } from './helpers.js';
let module;
try { module = await import('../app.js'); } catch (error) { if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error; }
test('auth distinguishes a rejected token from an unavailable Firebase verifier', async () => {
  const { createRequireAuth } = await import('../middleware/auth.js');
  const authenticate = async code => {
    const result = {};
    const middleware = createRequireAuth(async () => { throw Object.assign(new Error('Internal details'), { code }); });
    await middleware({ headers: { authorization: 'Bearer synthetic-token' } }, {
      status(status) { result.status = status; return this; },
      json(body) { result.body = body; },
    }, () => assert.fail('The rejected request must never be authorized'));
    return result;
  };
  assert.equal((await authenticate('auth/id-token-expired')).status, 401);
  const unavailable = await authenticate('app/invalid-credential');
  assert.equal(unavailable.status, 503);
  assert.doesNotMatch(unavailable.body.message, /internal details/i);
});
test('application exposes health and requires authentication on every sensitive API', async () => {
  assert.equal(typeof module?.createApp, 'function');
  const app = module.createApp();
  assert.equal((await request(app, '/', {}, { method: 'GET' })).status, 200);
  for (const path of ['/chat', '/api/chat', '/growth', '/api/disease-detect', '/api/email/send', '/api/payment/create-order', '/api/orders']) {
    assert.equal((await request(app, path)).status, 401, path);
  }
});
test('application rejects untrusted browser origins and returns JSON for unknown APIs', async () => {
  assert.equal(typeof module?.createApp, 'function');
  const app = module.createApp();
  assert.equal((await request(app, '/', {}, { method: 'GET', headers: { origin: 'https://attacker.invalid' } })).status, 403);
  const missing = await request(app, '/missing', {}, { method: 'GET' });
  assert.equal(missing.status, 404); assert.equal(missing.body.success, false);
});

test('the live API accepts the HyGrow web origin without relaxing authentication', async t => {
  const previousUrl = process.env.RENDER_EXTERNAL_URL;
  const previousOrigins = process.env.ALLOWED_ORIGINS;
  t.after(() => {
    if (previousUrl === undefined) delete process.env.RENDER_EXTERNAL_URL;
    else process.env.RENDER_EXTERNAL_URL = previousUrl;
    if (previousOrigins === undefined) delete process.env.ALLOWED_ORIGINS;
    else process.env.ALLOWED_ORIGINS = previousOrigins;
  });
  process.env.RENDER_EXTERNAL_URL = 'https://hygrow.onrender.com';
  process.env.ALLOWED_ORIGINS = 'https://custom.example';
  const app = module.createApp();
  const path = '/api/daily-sensor-logs';
  const origin = 'https://hygrow-virid.vercel.app';

  const preflight = await request(app, path, {}, {
    method: 'OPTIONS',
    headers: { origin, 'access-control-request-method': 'GET', 'access-control-request-headers': 'Authorization' },
  });
  assert.equal(preflight.status, 204);
  assert.equal((await request(app, path, {}, { method: 'GET', headers: { origin } })).status, 401);
  assert.equal((await request(app, '/', {}, { method: 'GET', headers: { origin: 'https://custom.example' } })).status, 200);
  assert.equal((await request(app, '/', {}, { method: 'GET', headers: { origin: `${origin}.example` } })).status, 403);
});

test('public contact bypasses login but validates input and limits repeated requests', async () => {
 const app = module.createApp();
 for(let index=0; index<5; index++) assert.equal((await request(app, '/api/contact')).status, 400);
 assert.equal((await request(app, '/api/contact')).status, 429);
 assert.equal((await request(app, '/api/email/send')).status, 401);
});
