import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const source = await readFile(new URL('../src/services/coolifyAccount.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
const token = 'A'.repeat(43);
const expiresAt = '2100-01-01T01:00:00.000Z';
const user = {
  uid: 'test-grower', name: 'Grower', role: 'farmer', email: 'grower@example.test', phone: null,
  createdAt: '2026-11-30T06:00:00.000Z', preferences: { isDarkMode: true, farmerFeatures: { sensors: { ph: false } } },
};

function client(nextResponse, values = new Map()) {
  const calls = [];
  const sessionStorage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) };
  const exports = {};
  vm.runInNewContext(outputText, {
    exports, process: { env: { EXPO_PUBLIC_HYGROW_DATA_BACKEND: 'postgres' } }, window: { sessionStorage },
    require: () => ({ SENSOR_CHANNELS: { ph: 'pH' } }), AbortController, setTimeout, clearTimeout,
    async fetch(url, options) {
      calls.push({ url, options });
      const { status = 200, body } = await nextResponse(url, options);
      return { status, ok: status >= 200 && status < 300, json: async () => body };
    },
  });
  return { api: exports, calls, values };
}

test('Coolify uses only its same-origin account API and exposes a verified account and token', async () => {
  const first = client(async () => ({ body: { token, expiresAt, user } }));
  const profile = await first.api.loginCoolifyAccount(user.email, 'a sufficient password');
  assert.equal(first.api.usesCoolifyAccounts, true);
  assert.equal(profile.id, user.uid);
  assert.equal(profile.preferences.isDarkMode, true);
  assert.equal(profile.preferences.farmerFeatures.sensors.ph, false);
  assert.equal(first.api.getCoolifySessionUid(), user.uid);
  assert.equal(first.api.getCoolifyToken(), token);
  assert.equal(first.calls[0].url, '/api/account/login');
  assert.equal(first.calls[0].options.redirect, 'error');
  assert.equal(first.values.size, 1);
  assert.deepEqual(JSON.parse([...first.values.values()][0]), { token, expiresAt });

  const second = client(async () => ({ body: { user } }), first.values);
  assert.equal(second.api.getCoolifySessionUid(), null);
  assert.equal(second.api.getCoolifyToken(), null);
  assert.equal((await second.api.restoreCoolifyAccount()).id, user.uid);
  assert.equal(second.calls[0].url, '/api/account');
  assert.equal(second.calls[0].options.headers.Authorization, `Bearer ${token}`);
});

test('temporary errors preserve stored credentials and a rejected session removes them', async () => {
  const first = client(async () => ({ body: { token, expiresAt, user } }));
  await first.api.loginCoolifyAccount(user.email, 'a sufficient password');
  let unavailable = true;
  const second = client(async () => unavailable ? { status: 503, body: { message: 'Try again soon.' } } : { status: 401 }, first.values);
  await assert.rejects(second.api.restoreCoolifyAccount(), /Try again soon/);
  assert.equal(second.values.size, 1);
  assert.equal(second.api.getCoolifyToken(), null);
  unavailable = false;
  assert.equal(await second.api.restoreCoolifyAccount(), null);
  assert.equal(second.values.size, 0);
});

test('sign-out revokes the current token and discards a profile response from the previous session', async () => {
  let finishPatch;
  const pendingPatch = new Promise(resolve => { finishPatch = resolve; });
  const { api, values, calls } = client(async (url, options) => {
    if (url.endsWith('/logout')) return { body: { success: true } };
    if (options.method === 'PATCH') return pendingPatch;
    return { body: { token, expiresAt, user } };
  });
  await api.registerCoolifyAccount({ role: 'farmer', name: user.name, email: user.email, password: 'a sufficient password' });
  await assert.rejects(api.updateCoolifyProfile('different-user', { name: 'A change' }), /Sign in/);
  const update = api.updateCoolifyProfile(user.uid, { name: 'Updated' });
  await api.logoutCoolifyAccount();
  assert.equal(calls.at(-1).options.headers.Authorization, `Bearer ${token}`);
  assert.equal(api.getCoolifySessionUid(), null);
  assert.equal(values.size, 0);
  finishPatch({ body: { user: { ...user, name: 'Updated' } } });
  await assert.rejects(update, /session changed/);
});
