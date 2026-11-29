import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const source = await readFile(new URL('../src/hooks/useGoogleAccount.ts', import.meta.url), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;

function fixture({ existing = false, hasPassword = false } = {}) {
  const user = { uid: 'test-uid', email: 'user@example.test', displayName: 'Grower', providerData: [
    { providerId: 'google.com' }, ...(hasPassword ? [{ providerId: 'password' }] : []),
  ] };
  const auth = { currentUser: existing ? user : null };
  const changes = [];
  const modules = {
    react: { useState: () => [0, () => {}] },
    'firebase/auth': {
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
      signInWithGoogle: async () => { auth.currentUser = user; return { user }; },
    },
    './useAuth': { completeAuthRegistration: register => register() },
  };
  const exports = {};
  vm.runInNewContext(code, { exports, require: name => modules[name] });
  return { account: exports.useGoogleAccount(), changes };
}

test('Google sign-in without a linked profile never creates a second app profile', async () => {
  const { account, changes } = fixture();
  await assert.rejects(account.signIn(), error => error.code === 'hygrow/google-unlinked');
  assert.deepEqual(changes, ['sign-out']);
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
