import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const ts = require('typescript');
async function compile(relativePath) {
  const source = await readFile(new URL(relativePath, import.meta.url), 'utf8');
  return ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
}
const [hookCode, profileCode, providerCode, redirectCode, nativeCode] = await Promise.all([
  compile('../src/hooks/useGoogleAccount.ts'),
  compile('../src/services/googleAccountProfile.ts'),
  compile('../src/services/googleProvider.ts'),
  compile('../src/services/googleAccountRedirect.ts'),
  compile('../src/services/googleProvider.native.ts'),
]);

test('web starts Google sign-in in the current tab even when pop-ups are blocked', () => {
  const requests = new Map();
  const navigations = [];
  const exports = {};
  vm.runInNewContext(providerCode, {
    exports,
    require: () => ({ auth: { currentUser: null } }),
    crypto: { randomUUID: () => 'aaaaaaaa-0000-0000-0000-000000000001' },
    sessionStorage: { setItem: (key, value) => requests.set(key, JSON.parse(value)) },
    window: { open: () => null, location: { assign: url => navigations.push(url) } },
  });
  exports.startGoogleAccount('sign-in', 'customer');
  const id = 'aaaaaaaa-0000-0000-0000-000000000001';
  assert.deepEqual(navigations, [`/google-account?request=${id}`]);
  const request = requests.get(exports.googleTabKey(id));
  assert.equal(request.action, 'sign-in');
  assert.equal(request.createRole, 'customer');
  assert.equal(request.uid, null);
});

test('Google can return to the same request URL without replaying the initial redirect', async () => {
  const id = 'aaaaaaaa-0000-0000-0000-000000000001';
  const key = `hygrow:google-tab:${id}`;
  const user = { uid: 'linked-user' };
  const auth = { currentUser: null, authStateReady: async () => {} };
  const tabAuth = { authStateReady: async () => {}, signOut: async () => {} };
  const storage = new Map([[key, JSON.stringify({ action: 'sign-in', uid: null, createdAt: Date.now() })]]);
  const changes = [];
  const started = Promise.withResolvers();
  const modules = {
    '../../firebase': { default: { options: {} }, auth },
    './googleAccountProfile': { ensureGoogleProfile: async () => changes.push('check-profile') },
    './googleProvider': {
      GOOGLE_TAB_LIFETIME: 600_000, googleTabKey: () => key, GOOGLE_ACCOUNT_UPDATED: 'account-updated',
    },
    'firebase/app': { getApps: () => [], initializeApp: () => ({}) },
    'firebase/firestore': { getFirestore: () => ({}) },
    'firebase/auth': {
      GoogleAuthProvider: class { addScope(scope) { assert.equal(scope, 'email'); } setCustomParameters() {} },
      initializeAuth: () => tabAuth,
      signInWithRedirect: () => {
        changes.push('start');
        started.resolve();
        return new Promise(() => {});
      },
      getRedirectResult: async () => ({ user, operationType: 'signIn' }),
      updateCurrentUser: async (_, next) => { auth.currentUser = next; },
    },
  };
  const loadFlow = () => {
    const exports = {};
    vm.runInNewContext(redirectCode, {
      exports, require: name => modules[name], URL,
      window: { location: { href: `https://hygrow-virid.vercel.app/google-account?request=${id}` } },
      sessionStorage: {
        getItem: name => storage.get(name) ?? null,
        setItem: (name, value) => storage.set(name, value),
        removeItem: name => storage.delete(name),
      },
      localStorage: { setItem() {}, removeItem() {} },
    });
    return exports.finishGoogleAccountTab;
  };
  await Promise.race([started.promise, loadFlow()()]);
  assert.equal((await loadFlow()()).action, 'sign-in');
  assert.deepEqual(changes, ['start', 'check-profile']);
  assert.equal(auth.currentUser, user);
  await assert.rejects(loadFlow()(), { code: 'hygrow/google-tab-expired' });
});

test('iOS Google sign-in exchanges a verified browser callback with PKCE', async () => {
  const clientId = '12345-ios.apps.googleusercontent.com';
  const redirectUri = 'com.googleusercontent.apps.12345-ios:/oauth2callback';
  const auth = { currentUser: null };
  const exchanges = [];
  let callback = { type: 'success', params: { code: 'issued-code' } };
  const modules = {
    '../../firebase': { auth },
    '../../googleOAuth.json': { __esModule: true, default: { iosClientId: clientId } },
    'expo': { requireOptionalNativeModule: () => null },
    'react-native': { Platform: { OS: 'ios' } },
    'expo-auth-session': {
      AuthRequest: class {
        codeVerifier = 'request-verifier';
        constructor(config) {
          assert.equal(config.clientId, clientId);
          assert.equal(config.redirectUri, redirectUri);
          assert.equal(config.usePKCE, true);
        }
        async promptAsync() { return callback; }
      },
      async exchangeCodeAsync(request) {
        exchanges.push([request.code, request.redirectUri, request.extraParams.code_verifier]);
        return { idToken: 'verified-id-token', accessToken: 'access-token' };
      },
    },
    'firebase/auth': {
      GoogleAuthProvider: { credential: (idToken, accessToken) => ({ idToken, accessToken }) },
      signInWithCredential: async (target, credential) => {
        assert.equal(target, auth);
        return credential.idToken;
      },
    },
  };
  const exports = {};
  vm.runInNewContext(nativeCode, { exports, require: name => modules[name], process: { env: {} } });
  assert.equal(await exports.signInWithGoogle(), 'verified-id-token');
  callback = { type: 'error', params: { code: 'unverified-code' } };
  await assert.rejects(exports.signInWithGoogle(), { code: 'hygrow/google-callback-failed' });
  assert.deepEqual(exchanges, [['issued-code', redirectUri, 'request-verifier']]);
});

function fixture({ existing = false, hasPassword = false, linked = true, platform = 'ios', signInError, missingEmail = false, coolify = false } = {}) {
  const user = {
    uid: 'test-uid', email: missingEmail ? null : 'user@example.test', displayName: 'Grower',
    providerData: [
      ...(linked ? [{ providerId: 'google.com', email: 'user@example.test' }] : []),
      ...(hasPassword ? [{ providerId: 'password' }] : []),
    ],
  };
  const auth = { currentUser: existing ? user : null };
  const changes = [];
  const modules = {
    react: { useEffect: () => {}, useState: () => [0, () => {}] },
    'react-native': { Platform: { OS: platform } },
    'firebase/auth': {
      EmailAuthProvider: { credential: (email, password) => ({ email, password }) },
      linkWithCredential: async (target, credential) => {
        assert.equal(target, user);
        changes.push(['link-password', target.uid, credential.email, credential.password]);
        user.providerData.push({ providerId: 'password' });
      },
      signOut: async () => { changes.push('sign-out'); auth.currentUser = null; },
      unlink: async (_user, provider) => changes.push(provider),
    },
    'firebase/firestore': {
      doc: (_db, collection, id) => `${collection}/${id}`,
      runTransaction: (_db, transaction) => transaction({
        get: async () => ({ exists: () => existing, get: () => 'user@example.test' }),
        set: (path, data) => changes.push({ path, role: data.role, email: data.email }),
      }),
      serverTimestamp: () => new Date(),
    },
    '../../firebase': { auth, db: {} },
    '../store/useAppStore': { __esModule: true, default: selector => selector({ user: auth.currentUser ? { id: user.uid } : null }) },
    '../services/googleProvider': {
      googleConfigured: true,
      signInWithGoogle: async () => {
        if (signInError) throw signInError;
        auth.currentUser = user;
        return { user };
      },
      reauthenticateGoogle: async target => {
        assert.equal(target, user);
        changes.push(['verify-google', target.uid]);
      },
      startGoogleAccount: (action, role) => changes.push([action, role]),
    },
    './useAuth': { completeAuthRegistration: register => register() },
    '../services/coolifyAccount': { usesCoolifyAccounts: coolify },
  };
  const profile = {};
  vm.runInNewContext(profileCode, { exports: profile, require: name => modules[name] });
  modules['../services/googleAccountProfile'] = profile;
  const exports = {};
  vm.runInNewContext(hookCode, { exports, require: name => modules[name] });
  return { account: exports.useGoogleAccount(), changes, googleAccountError: exports.googleAccountError };
}

test('Google sign-in without a linked profile never creates a second app profile', async () => {
  const { account, changes, googleAccountError } = fixture();
  await assert.rejects(account.signIn(), error => {
    assert.equal(error.code, 'hygrow/google-unlinked');
    assert.match(googleAccountError(error), /not linked.*Settings.*Create account/);
    return true;
  });
  assert.deepEqual(changes, ['sign-out']);
});

test('an email collision tells the user how to link Google through their existing account', async () => {
  const signInError = { code: 'auth/account-exists-with-different-credential' };
  const { account, changes, googleAccountError } = fixture({ signInError });
  await assert.rejects(account.signIn(), error => {
    assert.match(googleAccountError(error), /not linked.*existing method.*Settings/);
    return true;
  });
  assert.deepEqual(changes, []);
});

test('Google sign-in keeps the existing account while explicit signup can create a profile', async () => {
  const linked = fixture({ existing: true });
  await linked.account.signIn();
  assert.deepEqual(linked.changes, []);

  const signup = fixture();
  await signup.account.signIn('customer');
  assert.deepEqual(signup.changes, [{ path: 'users/test-uid', role: 'customer', email: 'user@example.test' }]);
});

test('Google can sign in or provision a profile when Firebase omits its primary email', async () => {
  const linked = fixture({ existing: true, missingEmail: true });
  await linked.account.signIn();
  assert.deepEqual(linked.changes, []);

  const newAccount = fixture({ missingEmail: true });
  await assert.rejects(newAccount.account.signIn(), { code: 'hygrow/google-unlinked' });
  assert.deepEqual(newAccount.changes, ['sign-out']);
  await newAccount.account.signIn('customer');
  assert.deepEqual(newAccount.changes, ['sign-out', { path: 'users/test-uid', role: 'customer', email: '' }]);
});

test('the app keeps Google connected if it is the only sign-in method', async () => {
  const googleOnly = fixture({ existing: true });
  await assert.rejects(googleOnly.account.unlink(), /Set a password/);
  assert.deepEqual(googleOnly.changes, []);

  const both = fixture({ existing: true, hasPassword: true });
  await both.account.unlink();
  assert.deepEqual(both.changes, ['google.com']);
});

test('a Google-only account adds a password to the same UID using its provider email', async () => {
  const { account, changes } = fixture({ existing: true, missingEmail: true });
  await account.changePassword('', 'example-password');
  await account.unlink();
  assert.deepEqual(changes, [
    ['verify-google', 'test-uid'],
    ['link-password', 'test-uid', 'user@example.test', 'example-password'],
    'google.com',
  ]);
});

test('web starts Google with the selected signup role before creating a profile', async () => {
  const { account, changes } = fixture({ platform: 'web' });
  await account.signIn();
  await account.signIn('customer');
  assert.deepEqual(changes, [['sign-in', undefined], ['sign-in', 'customer']]);
});

test('web settings starts Google linking and Google-only password setup', async () => {
  const unlinked = fixture({ platform: 'web', existing: true, linked: false, hasPassword: true });
  assert.equal(await unlinked.account.link(), false);
  assert.deepEqual(unlinked.changes, [['link', undefined]]);

  const googleOnly = fixture({ platform: 'web', existing: true });
  googleOnly.account.openPasswordSetup();
  assert.deepEqual(googleOnly.changes, [['set-password', undefined]]);
});

test('Coolify neither signs in nor starts an OAuth link through the legacy project', async () => {
  const { account, changes } = fixture({ platform: 'web', existing: true, coolify: true });
  assert.equal(account.configured, false);
  assert.equal(account.linked, false);
  await assert.rejects(account.signIn('farmer'), /unavailable/);
  await assert.rejects(account.link(), /Sign in again/);
  assert.deepEqual(changes, []);
});
