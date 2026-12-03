import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = fs.readFileSync(new URL('../src/hooks/useAuth.ts', import.meta.url), 'utf8');
const code = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function harness({ signOutError, resetError, cachedFarmer, coolifyAccounts } = {}) {
  let authObserver, profileObserver, profileError, appStateObserver, reconnect;
  const timers = new Set();
  const auth = { currentUser: null };
  const resetRequests = [];
  const user = { uid: 'buyer', email: 'buyer@example.test', isAnonymous: false, getIdTokenResult: async () => ({ claims: {} }) };
  const state = {
    authInitialized: false, authRestoreError: null, user: null, logoutCount: 0,
    logout() { this.logoutCount++; Object.assign(this, { authInitialized: true, user: null, authRestoreError: null }); },
    beginAuthRestore() { Object.assign(this, { authInitialized: false, user: null, authRestoreError: null }); },
    login(profile) { Object.assign(this, { user: profile, authInitialized: true, authRestoreError: null }); },
    setLoading(loading) { this.loading = loading; },
    updateUser(fields) { Object.assign(this.user, fields); },
    syncPendingSensorFlags() {},
  };
  const store = Object.assign(selector => selector(state), {
    getState: () => state, setState: update => Object.assign(state, update),
  });
  const modules = {
    react: { useCallback: fn => fn, useEffect: fn => fn() },
    'react-native': { AppState: { currentState: 'active', addEventListener: (_, callback) => { appStateObserver = callback; return { remove() {} }; } } },
    'firebase/auth': {
      onAuthStateChanged: (_, observer) => { authObserver = observer; return () => {}; },
      signOut: async () => {
        if (signOutError) throw signOutError;
        auth.currentUser = null;
        authObserver(null);
      },
      sendPasswordResetEmail: async (target, email, settings) => {
        assert.equal(target, auth);
        resetRequests.push({ email, url: settings.url });
        if (resetError) throw resetError;
      },
    },
    'firebase/firestore': { doc: () => ({}), onSnapshot: (_, __, observer, error) => { profileObserver = observer; profileError = error; return () => {}; } },
    '../../firebase': { get auth() { assert.equal(coolifyAccounts, undefined, 'Coolify must not read Firebase auth'); return auth; }, db: {} },
    '../store/useAppStore': { default: store, __esModule: true },
    '@react-native-async-storage/async-storage': { default: { getItem: async () => cachedFarmer ? JSON.stringify(cachedFarmer) : null, removeItem: async () => {}, setItem: async () => {} }, __esModule: true },
    '../services/googleAccountProfile': { googleAccountEmail: identity => identity.email || identity.providerData?.[0]?.email || null },
    '../services/coolifyAccount': { usesCoolifyAccounts: Boolean(coolifyAccounts), isCoolifySessionOffline: () => false, ...coolifyAccounts },
    '../utils/offlineProfile': {
      offlineFarmer: (profile, uid, email) => profile?.id === uid && profile?.email === email ? profile : null,
      isOfflineFailure: error => error.code === 'unavailable',
      profileDeadline: result => result,
    },
  };
  const module = { exports: {} };
  vm.runInNewContext(code, {
    module, exports: module.exports, require: name => modules[name],
    setTimeout: fn => { timers.add(fn); return fn; }, clearTimeout: fn => timers.delete(fn),
    setInterval: fn => { reconnect = fn; return fn; }, clearInterval: () => { reconnect = undefined; },
  });
  module.exports.AuthBootstrap();
  return {
    state, user, auth, resetRequests, hook: module.exports.default, signedInHomePath: module.exports.signedInHomePath,
    timeout: () => timers.forEach(fn => fn()),
    activate: () => appStateObserver?.('active'),
    reconnect: () => reconnect?.(),
    restoreUser: () => { auth.currentUser = user; authObserver(user); },
    reportSignedOut: () => { auth.currentUser = null; authObserver(null); },
    profileOffline: () => profileError({ code: 'unavailable' }),
    publishProfile: () => profileObserver({
      metadata: { fromCache: false, hasPendingWrites: false },
      data: () => ({ name: 'Buyer', role: 'customer' }),
    }),
    async settle() { for (let step = 0; step < 20; step++) await Promise.resolve(); },
  };
}

test('slow native Firebase restore never publishes guest prematurely', async () => {
  const session = harness();
  session.timeout();
  assert.equal(session.state.authInitialized, false);
  assert.equal(session.state.logoutCount, 0);
  session.restoreUser();
  await session.settle();
  session.publishProfile();
  await session.settle();
  assert.equal(session.state.user.id, session.user.uid);
  assert.equal(session.hook().isAuthenticated, true);
  assert.equal(session.signedInHomePath(session.hook().user.role), '/(tabs)/market');
  assert.equal(session.signedInHomePath('farmer'), '/(tabs)/dashboard');
  assert.equal(session.signedInHomePath('admin'), '/(tabs)/dashboard');
});

test('temporary profile failure retains the Firebase user and can restore without signing in again', async () => {
  const session = harness();
  session.restoreUser();
  await session.settle();
  session.profileOffline();
  await session.settle();
  assert.equal(session.auth.currentUser, session.user);
  assert.equal(session.state.authInitialized, false);
  assert.equal(session.state.logoutCount, 0);
  assert.ok(session.hook().authRestoreError);

  session.hook().retryAuthRestore();
  await session.settle();
  session.publishProfile();
  await session.settle();
  assert.equal(session.hook().isAuthenticated, true);
  assert.equal(session.state.user.role, 'customer');
});

test('confirmed Firebase sign-out ends restoration and leaves the screen signed out', () => {
  const session = harness();
  session.timeout();
  session.reportSignedOut();
  assert.equal(session.state.authInitialized, true);
  assert.equal(session.state.logoutCount, 1);
  assert.equal(session.hook().authRestoreError, null);
  assert.equal(session.hook().isAuthenticated, false);
});

test('a persisted Google session can restore its matching farmer profile offline without a primary email', async () => {
  const cachedFarmer = { id: 'buyer', email: 'grower@example.test', role: 'farmer', name: 'Grower' };
  const session = harness({ cachedFarmer });
  session.user.email = null;
  session.user.providerData = [{ providerId: 'google.com', email: cachedFarmer.email }];
  session.restoreUser();
  await session.settle();
  session.profileOffline();
  await session.settle();
  assert.equal(session.hook().isAuthenticated, true);
  assert.equal(session.state.user.email, cachedFarmer.email);
});

test('failed Firebase sign-out keeps the active account and reports the failure', async () => {
  const session = harness({ signOutError: new Error('Sign-out failed') });
  session.restoreUser();
  await session.settle();
  session.publishProfile();
  await session.settle();
  await assert.rejects(session.hook().logout(), /Sign-out failed/);
  assert.equal(session.hook().isAuthenticated, true);
  assert.equal(session.state.logoutCount, 0);
});

test('password recovery uses the same confirmation for known and unknown email addresses', async () => {
  for (const resetError of [undefined, { code: 'auth/user-not-found' }]) {
    const session = harness({ resetError });
    await session.hook().resetPassword('  grower@example.test  ');
    assert.deepEqual(session.resetRequests, [{ email: 'grower@example.test', url: 'https://hygrow-virid.vercel.app/login' }]);
  }
});

test('Coolify restores and saves the customer delivery address through its server profile', async () => {
  const profile = { id: 'new-buyer', email: 'buyer@example.test', name: 'Buyer', role: 'customer' };
  let uid = null;
  let unavailable = true;
  const recoveryRequests = [];
  const session = harness({ coolifyAccounts: {
    getCoolifySessionUid: () => uid,
    async restoreCoolifyAccount() {
      if (unavailable) throw new Error('Try again soon.');
      uid = profile.id;
      return profile;
    },
    accountDetailsInput: ({ address }) => ({ address }),
    async updateCoolifyProfile(accountUid, fields) {
      assert.equal(accountUid, uid);
      assert.equal(fields.profileDetails.address, '123 Market Road');
      return { ...profile, name: fields.name, phone: fields.phone, ...fields.profileDetails };
    },
    async logoutCoolifyAccount() { uid = null; },
    async requestCoolifyPasswordReset(email) { recoveryRequests.push(email); },
  } });
  await session.settle();
  assert.equal(session.hook().isAuthenticated, false);
  assert.equal(session.hook().authRestoreError, 'Try again soon.');
  unavailable = false;
  session.hook().retryAuthRestore();
  await session.settle();
  assert.equal(session.hook().isAuthenticated, true);
  assert.equal(session.signedInHomePath('customer'), '/(tabs)/market');
  await session.hook().updateProfile({ name: 'Updated', phone: '+91 55501', address: '123 Market Road' });
  assert.equal(session.state.user.name, 'Updated');
  assert.equal(session.state.user.address, '123 Market Road');
  await session.hook().resetPassword(' ' + profile.email + ' ');
  assert.deepEqual(recoveryRequests, [profile.email]);
  await session.hook().logout();
  assert.equal(session.hook().isAuthenticated, false);
});

test('Coolify native rechecks an offline session on foreground and a bounded interval', async () => {
  const profile = { id: 'native-farmer', email: 'farmer@example.test', name: 'Farmer', role: 'farmer' };
  let uid = null;
  let offline = true;
  let revoked = false;
  let checks = 0;
  const session = harness({ coolifyAccounts: {
    supportsCoolifyOfflineRestore: true,
    isCoolifySessionOffline: () => offline,
    getCoolifySessionUid: () => uid,
    async restoreCoolifyAccount() {
      checks++;
      await Promise.resolve();
      uid = revoked ? null : profile.id;
      return revoked ? null : { ...profile, name: offline ? profile.name : 'Online farmer' };
    },
  } });
  await session.settle();
  assert.equal(checks, 1);
  assert.equal(session.hook().isAuthenticated, true);
  session.reconnect();
  session.activate();
  offline = false;
  await session.settle();
  assert.equal(checks, 2);
  assert.equal(session.hook().user.name, 'Online farmer');
  revoked = true;
  session.activate();
  await session.settle();
  assert.equal(checks, 3);
  assert.equal(session.hook().isAuthenticated, false);
  session.activate();
  await session.settle();
  assert.equal(checks, 3);
});
