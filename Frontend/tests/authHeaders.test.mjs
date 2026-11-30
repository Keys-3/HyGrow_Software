import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const source = await readFile(new URL('../src/services/authHeaders.js', import.meta.url), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;

function fixture({ coolify = true, status = 200 } = {}) {
  let uid = 'farmer-a';
  let token = 'opaque-a';
  let currentUser = { uid, getIdToken: async refresh => refresh ? 'fresh-legacy-token' : 'legacy-token' };
  const calls = [];
  const auth = { get currentUser() {
    assert.equal(coolify, false, 'Coolify must not access Firebase Auth');
    return currentUser;
  } };
  const fetch = async (url, options) => {
    calls.push({ url, options });
    return { status };
  };
  const modules = {
    '../utils/apiConfig': { getBackendUrl: () => 'https://legacy.example.test' },
    '../utils/securityPolicy': { requireBackendUrl: value => value },
    '../../firebase': { auth },
    './coolifyAccount': { usesCoolifyAccounts: coolify, getCoolifySessionUid: () => uid, getCoolifyToken: () => token },
    './coolifyAccountPlatform': { coolifyAccountUrl: path => path, fetchCoolifyAccount: fetch },
  };
  const api = {};
  vm.runInNewContext(code, { exports: api, require: name => modules[name], fetch, Headers, URL });
  return { api, calls, switchTo(uidValue, tokenValue) { uid = uidValue; token = tokenValue; currentUser = { ...currentUser, uid }; } };
}

test('Coolify uses only the isolated API path, sends its opaque credential, and does not retry a 401', async () => {
  const { api, calls } = fixture({ status: 401 });
  await api.fetchWithAuth('/api/chat', { method: 'POST', body: '{}' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/chat');
  assert.equal(new Headers(calls[0].options.headers).get('authorization'), 'Bearer opaque-a');
  for (const url of ['https://legacy.example.test/api/chat', '//bad.example.test/chat', '/\\bad.example.test/chat']) {
    await assert.rejects(api.fetchWithAuth(url), /invalid|relative|local/i);
  }
  assert.equal(calls.length, 1);
});

test('a stale Coolify session guard rejects account switches and fresh tokens for the same account', () => {
  const { api, switchTo } = fixture();
  const isCurrent = api.captureAuthSession('farmer-a');
  assert.equal(isCurrent(), true);
  switchTo('farmer-a', 'another-token');
  assert.equal(isCurrent(), false);
  assert.equal(api.captureAuthSession('another-farmer')(), false);
  switchTo(null, null);
  assert.equal(api.captureAuthSession('farmer-a')(), false);
});

test('legacy relative paths still use the configured backend and allow one Firebase refresh', async () => {
  const { api, calls } = fixture({ coolify: false, status: 401 });
  await api.fetchWithAuth('/growth', { method: 'POST' });
  assert.deepEqual(calls.map(({ url }) => url), ['https://legacy.example.test/growth', 'https://legacy.example.test/growth']);
  assert.deepEqual(calls.map(({ options }) => new Headers(options.headers).get('authorization')), ['Bearer legacy-token', 'Bearer fresh-legacy-token']);
});
