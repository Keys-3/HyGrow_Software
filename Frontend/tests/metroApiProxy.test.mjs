import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const configSource = readFileSync(new URL('../metro.config.js', import.meta.url), 'utf8');

async function listen(t, handler) {
  const server = http.createServer(handler).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
}

test('Metro forwards Postgres API traffic through its own origin', async t => {
  const api = await listen(t, async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    res.writeHead(201, { 'Content-Type': 'application/json', 'Set-Cookie': 'api=private' });
    res.end(JSON.stringify({ path: req.url, token: req.headers.authorization, account: req.headers['x-hygrow-account'], cookie: req.headers.cookie, body }));
  });
  const module = { exports: {} };
  const load = name => name === 'expo/metro-config' ? { getDefaultConfig: () => ({ resolver: {}, server: {} }) } : require(name);
  load.resolve = require.resolve;
  vm.runInNewContext(configSource, {
    module, URL, __dirname: '.', process: { env: { EXPO_PUBLIC_BACKEND_URL: api } },
    require: load,
  });
  const metro = await listen(t, module.exports.server.enhanceMiddleware((_req, res) => res.end('Expo page')));
  const response = await fetch(metro + '/api/account?check=1', {
    method: 'POST',
    headers: { Authorization: 'Bearer fixture', 'X-HyGrow-Account': '11111111-1111-4111-8111-111111111111', Cookie: 'web=private' },
    body: '{}',
  });
  assert.equal(response.status, 201);
  assert.equal(response.headers.get('set-cookie'), null);
  assert.deepEqual(await response.json(), {
    path: '/api/account?check=1', token: 'Bearer fixture', account: '11111111-1111-4111-8111-111111111111', body: '{}',
  });
  assert.equal(await (await fetch(metro + '/market')).text(), 'Expo page');
});
