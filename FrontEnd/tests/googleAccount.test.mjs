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
const [hookCode, profileCode] = await Promise.all([
  compile('../src/hooks/useGoogleAccount.ts'),
  compile('../src/services/googleAccountProfile.ts'),
]);

function fixture({ existing = false, hasPassword = false, linked = true, platform = 'ios', signInError } = {}) {
  const user = { uid: 'test-uid', email: 'user@example.test', displayName: 'Grower', providerData: [
    ...(linked ? [{ providerId: 'google.com' }] : []), ...(hasPassword ? [{ providerId: 'password' }] : []),
  ] };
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
        get: async () => ({ exists: () => existing }),
        set: (path, data) => changes.push({ path, role: data.role }),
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
      openGoogleTab: (action, role) => changes.push([action, role]),
    },
    './useAuth': { completeAuthRegistration: register => register() },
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
  assert.deepEqual(signup.changes, [{ path: 'users/test-uid', role: 'customer' }]);
});

test('the app keeps Google connected if it is the only sign-in method', async () => {
  const googleOnly = fixture({ existing: true });
  await assert.rejects(googleOnly.account.unlink(), /Set a password/);
  assert.deepEqual(googleOnly.changes, []);

  const both = fixture({ existing: true, hasPassword: true });
  await both.account.unlink();
  assert.deepEqual(both.changes, ['google.com']);
});

test('a Google-only account adds a password to the same UID after confirming Google sign-in', async () => {
  const { account, changes } = fixture({ existing: true });
  await account.changePassword('', 'example-password');
  await account.unlink();
  assert.deepEqual(changes, [
    ['verify-google', 'test-uid'],
    ['link-password', 'test-uid', 'user@example.test', 'example-password'],
    'google.com',
  ]);
});

test('web sign-in sends the selected signup role to the tab without creating a profile in the original tab', async () => {
  const { account, changes } = fixture({ platform: 'web' });
  await account.signIn();
  await account.signIn('customer');
  assert.deepEqual(changes, [['sign-in', undefined], ['sign-in', 'customer']]);
});

test('web settings sends linking and Google-only password setup to the dedicated tab', async () => {
  const unlinked = fixture({ platform: 'web', existing: true, linked: false, hasPassword: true });
  assert.equal(await unlinked.account.link(), false);
  assert.deepEqual(unlinked.changes, [['link', undefined]]);

  const googleOnly = fixture({ platform: 'web', existing: true });
  googleOnly.account.openPasswordSetup();
  assert.deepEqual(googleOnly.changes, [['set-password', undefined]]);
});
