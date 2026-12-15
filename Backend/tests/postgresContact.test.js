import sharp from 'sharp';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createCoolifyApp } from '../coolifyApp.js';
import { createPostgresContactRouter } from '../routes/postgresContact.js';

const form = { replyTo: 'sender@example.test', subject: 'Help with HyGrow', text: 'Please contact me.' };

async function fixture(t, { redisUnavailable = false, behindCoolifyProxy = false } = {}) {
  const buckets = [];
  const deliveries = [];
  const counters = new Map();
  const getRedis = async () => {
    if (redisUnavailable) throw new Error('Redis unavailable');
    return { withAbortSignal: () => ({
      async eval(_script, { keys: [key], arguments: [window] }) {
        assert.equal(window, '3600000');
        buckets.push(key);
        const count = (counters.get(key) ?? 0) + 1;
        counters.set(key, count);
        return count;
      },
    }) };
  };
  const contactRouter = createPostgresContactRouter({ getRedis, supportEmail: 'support@example.test', getTransport: () => ({
    async sendMail(message) { deliveries.push(message); return { messageId: 'fixture-id' }; },
  }) });
  const app = createCoolifyApp({}, { contactRouter, behindCoolifyProxy });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const request = async (body, headers) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/contact`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  return { request, buckets, deliveries };
}

test('public Coolify contact uses the fixed recipient and validates request and image fields', async t => {
  const { request, deliveries } = await fixture(t);
  const response = await request({ ...form, attachments: [{
    encoding: 'base64', filename: '../evidence.png', content: (await sharp({ create: { width: 4, height: 3, channels: 3, background: 'green' } }).png().toBuffer()).toString('base64'),
  }] });
  assert.equal(response.status, 200);
  assert.equal(response.body.messageId, 'fixture-id');
  assert.equal(deliveries[0].to, 'support@example.test');
  assert.equal(deliveries[0].replyTo, form.replyTo);
  assert.equal(deliveries[0].attachments[0].filename, 'evidence.webp');
  assert.equal(deliveries[0].attachments[0].contentType, 'image/webp');
  assert.equal((await sharp(deliveries[0].attachments[0].content).metadata()).format, 'webp');
  assert.equal(deliveries[0].disableFileAccess, true);
  assert.equal((await request({ ...form, to: 'outside@example.test' })).status, 400);
  assert.equal((await request({ ...form, text: 'x'.repeat(7 * 1024 * 1024) })).status, 413);
  assert.equal(deliveries.length, 1);
});

test('network rate limits ignore untrusted forwarding headers and stop delivery when Redis is unavailable', async t => {
  const allowed = await fixture(t);
  for (let index = 0; index < 5; index += 1) {
    assert.equal((await allowed.request(form, { 'X-Forwarded-For': `192.0.2.${index + 1}` })).status, 200);
  }
  const limited = await allowed.request(form, { 'X-Forwarded-For': '198.51.100.1' });
  assert.equal(limited.status, 429);
  assert.equal(allowed.deliveries.length, 5);
  assert.equal(new Set(allowed.buckets).size, 1);
  assert.match(allowed.buckets[0], /^hygrow:limits:support-contact:[a-f0-9]{64}$/);
  const unavailable = await fixture(t, { redisUnavailable: true });
  assert.equal((await unavailable.request(form)).status, 503);
  assert.deepEqual(unavailable.deliveries, []);
});

test('Coolify ingress forwards separate client networks to the Redis limiter', async t => {
  const { request, deliveries, buckets } = await fixture(t, { behindCoolifyProxy: true });
  const first = { 'X-Forwarded-For': '192.0.2.10, 172.18.0.5' };
  const second = { 'X-Forwarded-For': '198.51.100.20, 172.18.0.5' };
  for (let index = 0; index < 5; index += 1) assert.equal((await request(form, first)).status, 200);
  assert.equal((await request(form, first)).status, 429);
  assert.equal((await request(form, second)).status, 200);
  assert.equal(deliveries.length, 6);
  assert.equal(new Set(buckets).size, 2);
});
