import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import { createCoolifyApp } from '../coolifyApp.js';
import { createWhatsAppWebhookRouter } from '../routes/whatsappWebhook.js';

const config = { appSecret: 'test-secret', verifyToken: 'test-token', phoneNumberId: '12345678' };
const message = { from: '12025550123', type: 'text', text: { body: 'Verify HyGrow 123456' }, timestamp: '1780000000' };
const change = (messages, recipient = config.phoneNumberId) => ({
  field: 'messages', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: recipient }, messages },
});
const envelope = { object: 'whatsapp_business_account', entry: [{ changes: [change([message])] }] };
const sign = body => 'sha256=' + createHmac('sha256', config.appSecret).update(body).digest('hex');

async function fixture(t, overrides = {}) {
  const received = [];
  const whatsappWebhookRouter = createWhatsAppWebhookRouter({ ...config, receive: async data => received.push(data), ...overrides });
  const server = createCoolifyApp({}, { whatsappWebhookRouter }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/api/whatsapp/webhook`;
  function post(body, signature = sign(body), extraHeaders = {}) {
    const headers = { 'Content-Type': 'application/json', ...extraHeaders };
    if (signature) headers['X-Hub-Signature-256'] = signature;
    return fetch(url, { method: 'POST', body, headers });
  }
  return { received, url, post };
}

test('WhatsApp routes remain unavailable when webhook credentials are incomplete', async t => {
  const { url, post } = await fixture(t, { appSecret: ' ' });
  assert.equal((await fetch(url + '?hub.mode=subscribe&hub.verify_token=test-token&hub.challenge=123')).status, 404);
  assert.equal((await post(JSON.stringify(envelope))).status, 404);
});

test('WhatsApp requires the subscription token and returns the original challenge as text', async t => {
  const { url } = await fixture(t);
  const query = '?hub.mode=subscribe&hub.verify_token=test-token&hub.challenge=00123';
  const response = await fetch(url + query);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^text\/plain/);
  assert.equal(await response.text(), '00123');
  assert.equal((await fetch(url + query.replace('test-token', 'wrong-token'))).status, 403);
  assert.equal((await fetch(url + query.replace('subscribe', 'other'))).status, 403);
  assert.equal((await fetch(url + query + '&hub.challenge=456')).status, 403);
  assert.equal((await fetch(url + query + '&hub.verify_token=test-token')).status, 403);
});

test('WhatsApp verifies the exact raw body before parsing or processing it', async t => {
  const { received, post } = await fixture(t);
  const body = JSON.stringify(envelope, null, 2);
  assert.equal((await post(body, null)).status, 403);
  assert.equal((await post(body, 'sha256=00')).status, 403);
  assert.equal((await post(body, sign(JSON.stringify(envelope)))).status, 403);
  assert.equal((await post('{', sign(body))).status, 403);
  assert.equal((await post('{')).status, 400);
  assert.deepEqual(received, []);
  assert.equal((await post(body)).status, 200);
  assert.deepEqual(received, [{ from: '+12025550123', text: message.text.body, timestamp: 1780000000000 }]);
});

test('WhatsApp rejects oversized, compressed and non-JSON webhook requests', async t => {
  const { received, post } = await fixture(t);
  const body = JSON.stringify(envelope);
  assert.equal((await post(body, sign(body), { 'Content-Type': 'text/plain' })).status, 400);
  assert.equal((await post(body, sign(body), { 'Content-Encoding': 'gzip' })).status, 415);
  assert.equal((await post(body + ' '.repeat(1024 * 1024))).status, 413);
  assert.deepEqual(received, []);
});

test('WhatsApp accepts only inbound texts from phone numbers to the configured recipient across batches', async t => {
  const { received, post } = await fixture(t);
  const status = change(undefined);
  status.value.statuses = [{ status: 'delivered' }];
  const entry = [{ changes: [
    status, change([message], '999'), { ...change([message]), field: 'other' },
    change([null, { ...message, type: 'image' }, { ...message, from: undefined, from_user_id: 'US.123' },
      { ...message, from: '012' }, { ...message, text: {} }, { ...message, timestamp: '123.4' }, message]),
  ] }, { changes: [change([{ ...message, from: '12025550124' }])] }];
  assert.equal((await post(JSON.stringify({ ...envelope, object: 'other' }))).status, 200);
  assert.equal((await post(JSON.stringify({ ...envelope, entry }))).status, 200);
  assert.deepEqual(received.map(item => item.from), ['+12025550123', '+12025550124']);
});

test('WhatsApp receives a retryable status without error details if processing fails', async t => {
  const { post } = await fixture(t, { async receive() { throw new Error('private details'); } });
  const response = await post(JSON.stringify(envelope));
  assert.equal(response.status, 503);
  assert.doesNotMatch(await response.text(), /private details|123456/);
});
