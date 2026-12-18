import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

async function compile(file) {
  const source = await readFile(new URL(`../src/services/${file}`, import.meta.url), 'utf8');
  return ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
}

const [clientCode, webCode, nativeCode] = await Promise.all([
  compile('coolifyAccount.ts'), compile('coolifyAccountPlatform.ts'), compile('coolifyAccountPlatform.native.ts'),
]);
const token = 'A'.repeat(43);
const expiresAt = '2100-01-01T01:00:00.000Z';
const coolifyOrigin = 'https://hygrow-india.duckdns.org';
const legacyOrigin = 'https://hygrow.onrender.com';
const user = {
  uid: 'test-grower', name: 'Grower', role: 'farmer', email: 'grower@example.test', phone: null,
  createdAt: '2026-11-30T06:00:00.000Z', preferences: { isDarkMode: true, farmerFeatures: { sensors: { ph: false } } },
};
const cachedUser = { id: user.uid, email: user.email, role: user.role, name: user.name, created_at: user.createdAt };

function client(nextResponse, values = new Map(), { native = false, origin = coolifyOrigin, resolvedOrigin = origin,
  beforeWrite = async () => {}, beforeRead = async () => {}, openGoogle = async () => null,
  tabValues = new Map(), persistentStorage = true } = {}) {
  const calls = [];
  const writes = [];
  const storage = entries => ({
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
    removeItem: key => entries.delete(key),
  });
  async function fetch(url, options) {
    calls.push({ url, options });
    const { status = 200, body } = await nextResponse(url, options);
    return { status, ok: status >= 200 && status < 300, json: async () => body };
  }
  const platform = {};
  const modules = {
    '../utils/sensorPreferences': { SENSOR_CHANNELS: { ph: 'pH' } },
    './coolifyAccountPlatform': platform,
    './coolifyGoogleMobile': { openCoolifyGoogleMobile: openGoogle },
    '../utils/apiConfig': { PRODUCTION_BACKEND_URL: legacyOrigin, getBackendUrl: () => resolvedOrigin },
    '../utils/securityPolicy': { requireBackendUrl: value => {
      if (!value || new URL(value).protocol !== 'https:') throw new Error('The backend must use HTTPS.');
      return value;
    } },
    'expo/fetch': { fetch },
    'expo-secure-store': {
      WHEN_UNLOCKED_THIS_DEVICE_ONLY: 7,
      async getItemAsync(key) { await beforeRead(); return values.get(key) ?? null; },
      async setItemAsync(key, value, options) {
        await beforeWrite(key, value);
        writes.push({ key, value, options });
        values.set(key, value);
      },
      async deleteItemAsync(key) { values.delete(key); },
    },
  };
  const sandbox = {
    process: { env: { EXPO_PUBLIC_HYGROW_DATA_BACKEND: 'postgres', EXPO_PUBLIC_BACKEND_URL: origin } },
    require: name => modules[name], AbortController, URL, setTimeout, clearTimeout,
    ...(native ? {} : { window: {
      get localStorage() {
        if (!persistentStorage) throw new Error('Persistent storage is blocked');
        return storage(values);
      },
      sessionStorage: storage(tabValues),
    }, fetch }),
  };
  vm.runInNewContext(native ? nativeCode : webCode, { ...sandbox, exports: platform });
  const api = {};
  vm.runInNewContext(clientCode, { ...sandbox, exports: api });
  return { api, calls, values, writes };
}

test('WhatsApp verification starts explicitly and only accepts a prefilled message for a phone number', async () => {
  const contact = { configured: true, address: '+12025550123', verified: false };
  const challenge = { businessPhone: '+12025550199', message: 'Verify my HyGrow number: ' + 'X'.repeat(22), expiresAt };
  for (const native of [true, false]) {
    let result = { ...contact };
    const { api, calls, values } = client(async url => url.endsWith('/login') ? { body: { token, expiresAt, user } }
      : { body: { contact: result } }, new Map(), { native });
    await api.loginCoolifyAccount(user.email, 'a sufficient password');
    assert.equal((await api.coolifyPhoneVerification()).verified, false);
    assert.equal(calls[1].options.method, 'GET');
    assert.equal(calls[1].options.body, undefined);
    result = { ...contact, challenge };
    assert.equal((await api.coolifyPhoneVerification(true)).challenge.message, challenge.message);
    assert.ok(calls[2].url.endsWith('/api/account/phone/verify'));
    assert.equal(calls[2].options.method, 'POST');
    assert.deepEqual(JSON.parse(calls[2].options.body), { channel: 'whatsapp' });
    assert.equal(calls[2].options.headers.Authorization, 'Bearer ' + token);
    assert.ok(!JSON.stringify([...values]).includes(challenge.message));
    for (const override of [{ businessPhone: 'https://example.test' }, { expiresAt: 'invalid' }, { message: 'Edited' }]) {
      result = { ...contact, challenge: { ...challenge, ...override } };
      await assert.rejects(api.coolifyPhoneVerification(true), /Could not prepare WhatsApp verification/);
    }
    result = { ...contact, verified: true };
    assert.equal((await api.coolifyPhoneVerification()).verified, true);
  }
});

test('Coolify verifies the saved web session through its same-origin API after opening a new tab', async () => {
  const first = client(async () => ({ body: { token, expiresAt, user } }));
  const profile = await first.api.loginCoolifyAccount(user.email, 'a sufficient password');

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

test('an existing tab session is kept when a browser upgrades to persistent sign-in', async () => {
  const key = 'hygrow:coolify-account-session';
  const saved = JSON.stringify({ token, expiresAt });
  const tabValues = new Map([[key, saved]]);
  const response = async () => ({ body: { user } });
  const current = client(response, new Map(), { tabValues });
  assert.equal((await current.api.restoreCoolifyAccount()).id, user.uid);
  assert.equal(current.values.get(key), saved);
  assert.equal(tabValues.size, 0);
  const reopened = client(response, current.values);
  assert.equal((await reopened.api.restoreCoolifyAccount()).id, user.uid);
  await reopened.api.logoutCoolifyAccount();
  assert.equal(current.values.size, 0);
  const signedOut = client(async () => assert.fail('Signed-out browser must not restore'), current.values);
  assert.equal(await signedOut.api.restoreCoolifyAccount(), null);
});

test('a browser that blocks persistent storage can still restore within the open tab', async () => {
  const tabValues = new Map();
  const response = async () => ({ body: { token, expiresAt, user } });
  const browser = client(response, new Map(), { tabValues, persistentStorage: false });
  await browser.api.loginCoolifyAccount(user.email, 'fixture-password');
  assert.equal(browser.values.size, 0);
  assert.equal(tabValues.size, 1);
  const reloaded = client(response, browser.values, { tabValues, persistentStorage: false });
  assert.equal((await reloaded.api.restoreCoolifyAccount()).id, user.uid);
  await reloaded.api.logoutCoolifyAccount();
  assert.equal(tabValues.size, 0);
});

test('a 401 in an older tab does not remove a newer saved sign-in', async () => {
  const first = client(async (_url, options) => options.method === 'POST'
    ? { body: { token, expiresAt, user } }
    : { status: 401 });
  await first.api.loginCoolifyAccount(user.email, 'fixture-password');

  const newerToken = 'B'.repeat(43);
  const response = async () => ({ body: { token: newerToken, expiresAt, user } });
  const second = client(response, first.values);
  await second.api.loginCoolifyAccount(user.email, 'fixture-password');
  assert.equal(await first.api.restoreCoolifyAccount(), null);

  const reopened = client(response, first.values);
  assert.equal((await reopened.api.restoreCoolifyAccount()).id, user.uid);
  assert.equal(reopened.calls[0].options.headers.Authorization, `Bearer ${newerToken}`);
});

test('native Google password setup preserves the current account session and sends the password only to its authenticated API', async () => {
  const password = '12345678';
  const proof = { code: 'C'.repeat(43), verifier: 'V'.repeat(64) };
  let browserResult = null;
  const { api, calls } = client(async (url, options) => {
    if (url.endsWith('/google/password')) {
      assert.equal(options.headers.Authorization, `Bearer ${token}`);
      assert.deepEqual(JSON.parse(options.body), { password, ...proof });
      return { body: { user: { ...user, googleLinked: true, hasPassword: true } } };
    }
    return { body: { token, expiresAt, user } };
  }, new Map(), { native: true, openGoogle: async (...args) => {
    assert.deepEqual(args, [undefined, 'password']);
    return browserResult;
  } });
  assert.equal(api.coolifyMinimumPasswordLength, password.length);
  await assert.rejects(api.saveCoolifyPasswordWithMobileGoogle(password), /Sign in/);
  await api.redeemCoolifyGoogleMobile(proof);
  assert.equal(await api.saveCoolifyPasswordWithMobileGoogle(password), null);
  assert.equal(calls.length, 1);
  browserResult = proof;
  const account = await api.saveCoolifyPasswordWithMobileGoogle(password);
  assert.equal(account.id, user.uid);
  assert.equal(account.hasPassword, true);
  assert.equal(account.googleLinked, true);
  assert.equal(api.getCoolifyToken(), token);
  assert.equal(calls.length, 2);
});

test('native Google verification cannot set a password after the initiating session signs out', async () => {
  let finishBrowser;
  const browser = new Promise(resolve => { finishBrowser = resolve; });
  const { api, calls } = client(async (url) => ({ body: url.endsWith('/logout') ? {} : { token, expiresAt, user } }),
    new Map(), { native: true, openGoogle: () => browser });
  await api.loginCoolifyAccount(user.email, 'fixture-initial-password');
  const setup = api.saveCoolifyPasswordWithMobileGoogle('fixture-replacement-password');
  await api.logoutCoolifyAccount();
  finishBrowser({ code: 'C'.repeat(43), verifier: 'V'.repeat(64) });
  await assert.rejects(setup, /session changed/);
  assert.ok(calls.every(call => !call.url.endsWith('/google/password')));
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

test('native writes an origin-scoped secure credential and verifies it after startup', async () => {
  const first = client(async () => ({ body: { user, token, expiresAt } }), new Map(), { native: true });
  await first.api.loginCoolifyAccount(user.email, 'a sufficient password');
  assert.equal(first.calls[0].url, `${coolifyOrigin}/api/account/login`);
  assert.equal(first.calls[0].options.redirect, 'error');
  assert.equal(first.calls[0].options.credentials, 'omit');
  assert.equal(first.writes[0].options.keychainAccessible, 7);
  assert.deepEqual(JSON.parse(first.writes[0].value), { token, expiresAt, profile: cachedUser });

  const different = client(async () => { assert.fail('another origin cannot read this credential'); }, first.values, {
    native: true, origin: 'https://preview.example.test',
  });
  assert.equal(await different.api.restoreCoolifyAccount(), null);

  const restarted = client(async () => ({ body: { user } }), first.values, { native: true });
  assert.equal(restarted.api.getCoolifyToken(), null);
  assert.equal((await restarted.api.restoreCoolifyAccount()).id, user.uid);
  assert.equal(restarted.calls[0].options.headers.Authorization, `Bearer ${token}`);
  await restarted.api.logoutCoolifyAccount();
  assert.equal(first.values.size, 0);
});

test('native requires an explicit isolated HTTPS deployment before sending account credentials', async () => {
  for (const [origin, resolvedOrigin] of [
    ['', legacyOrigin], ['http://example.test', 'http://example.test'],
    [coolifyOrigin, legacyOrigin],
  ]) {
    const { api, calls } = client(async () => { assert.fail('invalid deployments cannot receive credentials'); }, new Map(), { native: true, origin, resolvedOrigin });
    await assert.rejects(api.loginCoolifyAccount(user.email, 'a sufficient password'), /HTTPS/);
    assert.equal(calls.length, 0);
  }
});

test('a signed-out native session cannot be restored by a pending secure-storage read', async () => {
  const first = client(async () => ({ body: { user, token, expiresAt } }), new Map(), { native: true });
  await first.api.loginCoolifyAccount(user.email, 'a sufficient password');
  let releaseRead, startedRead;
  const readGate = new Promise(resolve => { releaseRead = resolve; });
  const readStarted = new Promise(resolve => { startedRead = resolve; });
  let reads = 0;
  const { api, calls } = client(async () => ({ body: { success: true } }), first.values, {
    native: true,
    async beforeRead() {
      if (reads++ !== 0) return;
      startedRead();
      await readGate;
    },
  });
  const restore = api.restoreCoolifyAccount();
  const stale = assert.rejects(restore, /session changed/);
  await readStarted;
  await api.logoutCoolifyAccount();
  releaseRead();
  await stale;
  assert.equal(api.getCoolifyToken(), null);
  assert.equal(first.values.size, 0);
  assert.deepEqual(calls.map(call => call.url), [`${coolifyOrigin}/api/account/logout`]);
});

test('native secure writes finish in order and only the latest login publishes a token', async () => {
  let releaseWrite, startedWrite;
  const writeGate = new Promise(resolve => { releaseWrite = resolve; });
  const writeStarted = new Promise(resolve => { startedWrite = resolve; });
  const secondToken = 'B'.repeat(43);
  const second = { ...user, uid: 'test-buyer', email: 'buyer@example.test', role: 'customer' };
  const { api, values } = client(async (_url, options) => {
    const email = JSON.parse(options.body).email;
    return { body: email === second.email ? { user: second, token: secondToken, expiresAt } : { user, token, expiresAt } };
  }, new Map(), { native: true, async beforeWrite(_key, value) {
    if (JSON.parse(value).token === token) {
      startedWrite();
      await writeGate;
    }
  } });
  const oldRequest = api.loginCoolifyAccount(user.email, 'a sufficient password');
  const stale = assert.rejects(oldRequest, /session changed/);
  await writeStarted;
  const newRequest = api.loginCoolifyAccount(second.email, 'another sufficient password');
  releaseWrite();
  await stale;
  assert.equal((await newRequest).id, second.uid);
  assert.equal(api.getCoolifyToken(), secondToken);
  assert.deepEqual(JSON.parse([...values.values()][0]), {
    token: secondToken, expiresAt, profile: { ...cachedUser, id: second.uid, email: second.email, role: second.role },
  });
});

test('native cold start falls back only on transient failures and a later 401 removes the saved account', async () => {
  const first = client(async () => ({ body: { user, token, expiresAt } }), new Map(), { native: true });
  await first.api.loginCoolifyAccount(user.email, 'a sufficient password');
  let status = 503;
  const { api, values } = client(async () => ({ status, body: status === 200 ? { user: { ...user, name: 'Updated farmer' } } : { message: 'Server status error.' } }), first.values, { native: true });
  assert.equal(api.getCoolifyToken(), null);
  const profile = await api.restoreCoolifyAccount();
  assert.equal(profile.id, user.uid);
  assert.equal(profile.preferences, undefined);
  assert.equal(api.isCoolifySessionOffline(), true);
  status = 200;
  assert.equal((await api.restoreCoolifyAccount()).name, 'Updated farmer');
  assert.equal(api.isCoolifySessionOffline(), false);
  status = 401;
  assert.equal(await api.restoreCoolifyAccount(), null);
  assert.equal(api.getCoolifySessionUid(), null);
  assert.equal(values.size, 0);
});

test('native logout clears secure storage without waiting for a network response', async () => {
  const first = client(async () => ({ body: { user, token, expiresAt } }), new Map(), { native: true });
  await first.api.loginCoolifyAccount(user.email, 'a sufficient password');
  let finishLogout;
  const remoteLogout = new Promise(resolve => { finishLogout = resolve; });
  const { api, values, calls } = client(async url => {
    if (url.endsWith('/logout')) return remoteLogout;
    throw new Error('Offline');
  }, first.values, { native: true });
  assert.equal((await api.restoreCoolifyAccount()).id, user.uid);
  await api.logoutCoolifyAccount();
  assert.equal(values.size, 0);
  assert.equal(api.getCoolifySessionUid(), null);
  assert.equal(calls.at(-1).url, `${coolifyOrigin}/api/account/logout`);
  finishLogout({ status: 503 });
});

test('older native credentials require one successful restore and forbidden or expired credentials do not restore offline', async () => {
  const first = client(async () => ({ body: { user, token, expiresAt } }), new Map(), { native: true });
  await first.api.loginCoolifyAccount(user.email, 'a sufficient password');
  const [key] = first.values.keys();
  first.values.set(key, JSON.stringify({ token, expiresAt }));
  let status = 503;
  const older = client(async () => ({ status, body: status === 200 ? { user } : { message: 'Unavailable.' } }), first.values, { native: true });
  await assert.rejects(older.api.restoreCoolifyAccount(), /Unavailable/);
  assert.equal(older.api.getCoolifyToken(), null);
  status = 200;
  assert.equal((await older.api.restoreCoolifyAccount()).id, user.uid);
  assert.deepEqual(JSON.parse(first.values.get(key)).profile, cachedUser);
  const forbidden = client(async () => ({ status: 403, body: { message: 'Forbidden.' } }), first.values, { native: true });
  await assert.rejects(forbidden.api.restoreCoolifyAccount(), /Forbidden/);
  assert.equal(forbidden.api.getCoolifyToken(), null);
  first.values.set(key, JSON.stringify({ token, expiresAt: '2000-01-01T00:00:00Z', profile: cachedUser }));
  const expired = client(async () => { assert.fail('Expired sessions must not be sent'); }, first.values, { native: true });
  assert.equal(await expired.api.restoreCoolifyAccount(), null);
  assert.equal(expired.values.size, 0);
});

test('admin password sign-in restores the admin role after reopening the app', async () => {
  const admin = { ...user, uid: 'test-admin', email: 'admin@example.test', role: 'admin' };
  const response = async url => ({ body: url.endsWith('/login') ? { token, expiresAt, user: admin } : { user: admin } });
  const first = client(response, new Map(), { native: true });
  assert.equal((await first.api.loginCoolifyAccount(admin.email, 'fixture-password')).role, 'admin');
  const reopened = client(response, first.values, { native: true });
  assert.equal((await reopened.api.restoreCoolifyAccount()).role, 'admin');
});

test('signup surfaces an existing email without creating a session', async () => {
  const { api, values } = client(async () => ({ status: 409, body: { message: 'Duplicate account.' } }));
  await assert.rejects(api.registerCoolifyAccount({ name: user.name, email: user.email, role: user.role, password: 'fixture-password' }),
    api.SignupEmailInUseError);
  assert.equal(values.size, 0);
});
