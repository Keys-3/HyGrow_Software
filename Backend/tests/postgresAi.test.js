import sharp from 'sharp';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import express from 'express';
import { createRequireAuth } from '../middleware/auth.js';
import { createPostgresAiRouter } from '../routes/postgresAi.js';
import { errorHandler } from '../utils/errors.js';
import { request } from './helpers.js';
import { createChatGrounding } from '../services/chatGrounding.js';
import { chatArchiveSchema, chatTitle, createChatArchive } from '../services/chatArchive.js';
import { postgresAccountsSchema } from '../services/postgresAccounts.js';

test('PostgreSQL persists scoped chat titles and removes them with the conversation', {
  skip: !process.env.HYGROW_TEST_POSTGRES_URL,
}, async () => {
  const { Pool } = await import('pg');
  const connectionString = process.env.HYGROW_TEST_POSTGRES_URL;
  const schema = 'chat_test_' + randomUUID().replaceAll('-', '');
  const admin = new Pool({ connectionString });
  const pool = new Pool({ connectionString, options: '-c search_path=' + schema });
  try {
    await admin.query('CREATE SCHEMA ' + schema);
    await pool.query(postgresAccountsSchema);
    await pool.query(chatArchiveSchema);
    const [farmer, other, id, requestId] = Array.from({ length: 4 }, () => randomUUID());
    await pool.query(`INSERT INTO hygrow_accounts (uid, email, name, role, password_hash, created_at)
      VALUES ($1, 'chat-one@example.test', 'Farmer One', 'farmer', 'fixture', now()),
             ($2, 'chat-two@example.test', 'Farmer Two', 'farmer', 'fixture', now())`, [farmer, other]);
    const chat = createChatArchive(pool);
    await chat.saveTurn(farmer, id, requestId, 'How do I measure pH?', 'Use a calibrated meter.');
    await assert.rejects(chat.rename(other, id, 'Wrong owner'), { status: 404 });
    await chat.rename(farmer, id, 'Water chemistry');
    assert.equal((await chat.list(farmer))[0].title, 'Water chemistry');
    assert.equal((await chat.turns(farmer, id))[0].question, 'How do I measure pH?');
    await chat.remove(farmer, id);
    assert.deepEqual(await chat.list(farmer), []);
    const titles = await pool.query('SELECT title FROM hygrow_chat_titles WHERE uid = $1', [farmer]);
    assert.equal(titles.rowCount, 0);
  } finally {
    await pool.end();
    try { await admin.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE'); }
    finally { await admin.end(); }
  }
});

const requests = [
  ['/api/disease-detect', { imageBase64: (await sharp({ create: { width: 4, height: 3, channels: 3, background: 'green' } }).png().toBuffer()).toString('base64') }],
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
      assert.ok(file.endsWith('.webp'));
      assert.equal((await sharp(await readFile(file)).metadata()).format, 'webp');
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

test('Ask HyGrow retrieves measured data for the signed-in farmer, fails over, and isolates saved chats', async () => {
  const app = express();
  const account = 'farmer-a';
  const captured = Date.parse('2026-12-03T13:20:00Z');
  const snapshot = {
    sampleAgeMs: 1000, lastUpdated: new Date(captured + 1000), uploadIntervalMs: 10000,
    sensorStatus: {
      ph: { state: 'healthy', enabled: true, simulated: false },
      tds: { state: 'healthy', enabled: true, simulated: true },
    },
    ph_val: 6.1, tds_ppm: 900,
    device_auth_uid: 'private-device-identity', owner_uid: 'private-account-identity',
  };
  const retrieve = createChatGrounding({
    async devices(uid) {
      return uid === account ? [{
        deviceId: 'board-a', activeCycleId: 'cycle-a', activeCrop: 'Lettuce',
        activeTargets: { ph: { min: 5.8, max: 6.2 } }, lanKey: 'private-lan-key',
      }] : [];
    },
    async latest(uid, id) {
      assert.equal(uid, account);
      assert.equal(id, 'board-a');
      return snapshot;
    },
    async listCycles() { return [{ id: 'cycle-a', plantingDate: '2026-11-15', privateNote: 'private-crop-note' }]; },
  }, () => captured + 5000);
  const stored = new Map();
  const listTurns = (uid, id) => [...(stored.get(uid + '/' + id)?.values() ?? [])];
  const archive = {
    async findTurn(uid, id, requestId) { return stored.get(uid + '/' + id)?.get(requestId); },
    async turns(uid, id) { return listTurns(uid, id); },
    async list(uid) {
      return [...stored.keys()].filter(key => key.startsWith(uid + '/')).map(key => ({
        id: key.split('/')[1], title: listTurns(uid, key.split('/')[1])[0].question,
      }));
    },
    async remove(uid, id) { stored.delete(uid + '/' + id); },
    async saveTurn(uid, id, requestId, question, reply) {
      const key = uid + '/' + id;
      if (!stored.has(key)) stored.set(key, new Map());
      const entry = { id: requestId, question, reply };
      stored.get(key).set(requestId, entry);
      return entry;
    },
  };
  const calls = [];
  let allModelsDown = false;
  let permitAnswer, startAnswer;
  const answerReady = new Promise(resolve => { startAnswer = resolve; });
  const answerGate = new Promise(resolve => { permitAnswer = resolve; });
  app.use(createPostgresAiRouter({
    authenticate: createRequireAuth(async uid => ({ uid, role: 'farmer' })),
    getRedis: async () => ({ withAbortSignal: () => ({ eval: async () => 1 }) }),
    providers: { chat: { archive, retrieve, apiKey: () => 'fixture-key', model: () => 'primary', fallbackModel: 'backup',
      fetch: async (url, options) => {
        const body = JSON.parse(options.body);
        const scope = Boolean(body.generationConfig.responseJsonSchema);
        calls.push({ url, body, scope });
        if (allModelsDown || url.includes('/primary:')) return new Response(null, { status: 503 });
        if (!scope) {
          startAnswer();
          await answerGate;
        }
        const text = scope ? '{"allowed":true}' : 'Your pH of 6.1 was within your target.';
        return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }));
      },
    } },
  }));
  app.use(errorHandler);
  const first = '362476e0-5dcf-4e3c-93e6-880dfd8b1fc2';
  const direct = '56fda60a-b578-43c0-aa97-0136c6dc6c55';
  const conversationId = '8ce03a6e-0e4a-4392-b4c6-f644e6ffc51c';
  const auth = uid => ({ headers: { authorization: 'Bearer ' + uid } });
  const send = (message, requestId = first) => request(app, '/api/chat',
    { message, conversationId, requestId, deviceId: 'board-a' }, auth(account));
  const get = (path, uid = account) => request(app, '/api/chat' + path, undefined, { ...auth(uid), method: 'GET' });

  assert.match((await send("What's my latest pH?", direct)).body.reply, /6\.1/);
  assert.equal(calls.length, 0);
  const question = 'What does my reservoir pH mean for lettuce?';
  const answering = send(question);
  await answerReady;
  assert.equal((await get('/conversations/' + conversationId)).body.turns.at(-1).reply, '');
  permitAnswer();
  assert.equal((await answering).body.saved, true);
  assert.deepEqual(calls.map(call => [call.url.includes('/backup:'), call.scope]), [[false, true], [true, true], [true, false]]);
  assert.doesNotMatch(JSON.stringify(calls[0].body), /savedAccountData|private-lan-key/);
  const grounded = JSON.parse(calls.at(-1).body.contents.at(-1).parts[0].text);
  assert.equal(grounded.savedAccountData.readings.length, 1);
  assert.equal(grounded.savedAccountData.readings[0].value, 6.1);
  assert.equal(grounded.savedAccountData.capturedAt, new Date(captured).toISOString());
  assert.doesNotMatch(JSON.stringify(grounded), /private-|board-a/);
  assert.equal((await send(question)).body.saved, true);
  assert.equal(calls.length, 3);
  assert.equal((await send('Different question')).status, 409);
  assert.equal((await get('/conversations/' + conversationId)).body.turns.length, 2);
  assert.equal((await get('/conversations/' + conversationId, 'farmer-b')).status, 404);
  assert.deepEqual((await get('/conversations', 'farmer-b')).body.conversations, []);
  assert.equal((await get('/suggestions?deviceId=board-a')).body.suggestions[0].label, 'Latest readings');
  assert.equal((await get('/suggestions?deviceId=board-a', 'farmer-b')).body.suggestions[0].label, 'Check pH');
  allModelsDown = true;
  const sendWithoutArchive = message => request(app, '/api/chat', { message, deviceId: 'board-a' }, auth(account));
  assert.match((await sendWithoutArchive('what do you like?')).body.reply, /helps with hydroponics/);
  assert.match((await sendWithoutArchive('Which readings are outside my targets?')).body.reply, /within range/);
  assert.match((await sendWithoutArchive('Is my pH in range?')).body.reply, /within the configured 5\.8–6\.2 range/);
  assert.match((await sendWithoutArchive('Show my latest sensor readings')).body.reply, /\| pH \| 6\.1 \|/);
  assert.match((await sendWithoutArchive('Show a hydroponic flow diagram')).body.reply, /flowchart TD/);
  assert.equal(calls.length, 3);
  assert.match((await sendWithoutArchive('How much light does lettuce need?')).body.reply, /couldn’t verify a reliable answer/);

  const deletePath = '/api/chat/conversations/' + conversationId;
  const remove = uid => request(app, deletePath, undefined, { ...auth(uid), method: 'DELETE' });
  assert.equal((await request(app, deletePath, undefined, { method: 'DELETE' })).status, 401);
  assert.equal((await remove('farmer-b')).status, 204);
  assert.equal((await get('/conversations/' + conversationId)).body.turns.length, 2);
  assert.equal((await remove(account)).status, 204);
  assert.equal((await remove(account)).status, 204);
  assert.equal((await get('/conversations/' + conversationId)).status, 404);
  assert.deepEqual((await get('/conversations')).body.conversations, []);
});

test('conversation titles summarize common first questions and cap long titles', () => {
  assert.equal(chatTitle('Show my latest sensor readings'), 'Latest sensor readings');
  assert.equal(chatTitle('Summarize my current crop.'), 'Current crop');
  assert.ok(chatTitle('How can I check the extra long but valid hydroponic explanation about nutrient reservoirs?').length <= 64);
});
