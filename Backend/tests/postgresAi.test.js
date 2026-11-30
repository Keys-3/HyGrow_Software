import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import express from 'express';
import { createRequireAuth } from '../middleware/auth.js';
import { createPostgresAiRouter } from '../routes/postgresAi.js';
import { errorHandler } from '../utils/errors.js';
import { request } from './helpers.js';

const requests = [
  ['/api/disease-detect', { imageBase64: 'iVBORw0KGgo=' }],
  ['/growth', { temperature: 24, humidity: 65, tds: 900, ph: 6 }],
  ['/api/chat', { message: 'How much light does lettuce need?' }],
  ['/chat', { message: 'How much light does lettuce need?' }],
];

function fixture({ count = 1 } = {}) {
  const calls = [];
  const app = express();
  const authenticate = createRequireAuth(async (token) => {
    if (token === 'invalid') throw new Error('Unknown session');
    return { uid: token + '-account', role: token === 'buyer' ? 'customer' : 'farmer', hygrowDevice: token === 'device' };
  });
  const getRedis = async () => ({ withAbortSignal: () => ({
    async eval(_script, { keys }) { calls.push(keys[0]); return count; },
  }) });
  app.use(createPostgresAiRouter({ authenticate, getRedis, providers: {
    async detectDisease(file) {
      assert.equal((await readFile(file)).length, 8);
      calls.push('disease');
      return { data: ['Healthy'] };
    },
    predictGrowth: async values => {
      assert.deepEqual(values, requests[1][1]);
      calls.push('growth');
      return [24, 'On track', 'Keep observing.'];
    },
    chat: {
      apiKey: () => 'fake-key', model: () => 'fake-model',
      fetch: async (_url, options) => {
        const classify = Boolean(JSON.parse(options.body).generationConfig.responseJsonSchema);
        calls.push(classify ? 'scope' : 'chat');
        return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: classify ? '{"allowed":true}' : 'Try a consistent schedule.' }] } }] }) };
      },
    },
  } }));
  app.use((_req, res) => res.status(404).json({ message: 'Missing route' }));
  app.use(errorHandler);
  return { app, calls };
}

test('Coolify AI only allows a signed-in human farmer to reach the provider', async () => {
  const { app, calls } = fixture();
  for (const [path, body] of requests) {
    assert.equal((await request(app, path, body)).status, 401);
    assert.equal((await request(app, path, body, { headers: { authorization: 'Bearer invalid' } })).status, 401);
    assert.equal((await request(app, path, body, { headers: { authorization: 'Bearer buyer' } })).status, 403);
    assert.equal((await request(app, path, body, { headers: { authorization: 'Bearer device' } })).status, 403);
  }
  assert.deepEqual(calls, []);
  assert.equal((await request(app, '/api/other', {})).status, 404);
});

test('Coolify routes reuse the existing AI request and response formats', async () => {
  const { app, calls } = fixture();
  const responses = [];
  for (const [path, body] of requests) {
    responses.push(await request(app, path, body, { headers: { authorization: 'Bearer farmer' } }));
  }
  assert.deepEqual(responses.map(({ status }) => status), [200, 200, 200, 200]);
  assert.equal(responses[0].body.result.disease, 'Healthy');
  assert.equal(responses[1].body.prediction.harvestTime, 24);
  assert.equal(responses[2].body.reply, 'Try a consistent schedule.');
  assert.deepEqual(responses[3].body, responses[2].body);
  assert.deepEqual(calls.filter(call => !call.includes(':')), ['disease', 'growth', 'scope', 'chat', 'scope', 'chat']);
  const limits = calls.filter(call => call.startsWith('hygrow:limits:'));
  assert.equal(limits.length, 4);
  assert.equal(limits[2], limits[3]);
  assert.notEqual(limits[0], limits[1]);
  assert.ok(limits.every(key => !key.includes('farmer-account')));
});

test('Redis rate limits reject requests before provider access', async () => {
  const { app, calls } = fixture({ count: 100 });
  for (const [path, body] of requests) {
    assert.equal((await request(app, path, body, { headers: { authorization: 'Bearer farmer' } })).status, 429);
  }
  assert.equal(calls.length, 4);
  assert.ok(calls.every(call => call.startsWith('hygrow:limits:')));
});
