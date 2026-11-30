import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { errorHandler } from '../utils/errors.js';
import { request } from './helpers.js';

const { createAccountsRouter } = await import('../routes/accounts.js');
const googleToken = { uid: 'signed-in-user', firebase: {
  sign_in_provider: 'google.com', identities: { 'google.com': ['google-subject'] },
} };
const googleIdentity = { providerId: 'google.com', uid: 'google-subject', email: 'grower@example.com', displayName: 'Garden Grower' };
const path = '/google-profile';

function setup({ token = googleToken, provider = googleIdentity, emailOwners = [], profile } = {}) {
  const profiles = new Map(Object.entries(profile || {}));
  const auth = {
    async getUser(uid) {
      assert.equal(uid, googleToken.uid);
      return { uid, providerData: [provider] };
    },
    async getUsers(identifiers) {
      assert.deepEqual(identifiers, [{ email: googleIdentity.email }]);
      return { users: emailOwners };
    },
  };
  const collection = {
    doc: id => ({ id, get: async () => ({ exists: profiles.has(id) }) }),
    where(field, operator, email) {
      assert.equal(field, 'email');
      assert.equal(operator, '==');
      return { limit: () => ({ email }) };
    },
  };
  const database = {
    collection(name) { assert.equal(name, 'users'); return collection; },
    runTransaction: async handler => handler({
      get: ref => ref.id ? ref.get() : { empty: ![...profiles.values()].some(value => value.email === ref.email) },
      create(ref, body) {
        assert.equal(profiles.has(ref.id), false);
        profiles.set(ref.id, body);
      },
    }),
  };
  const app = express();
  app.use((req, res, next) => { req.user = token; next(); });
  app.use(createAccountsRouter({ getAuth: async () => auth, getDatabase: async () => database }));
  app.use(errorHandler);
  return { app, profiles };
}

test('Google profile setup uses the signed-in UID and Admin provider email', async () => {
  const { app, profiles } = setup();
  const response = await request(app, path, { role: 'farmer', email: 'ignored@example.com', uid: 'ignored' });
  assert.equal(response.status, 201);
  assert.deepEqual(response.body, { success: true, created: true });
  const { createdAt, ...profile } = profiles.get(googleToken.uid);
  assert.ok(createdAt);
  assert.deepEqual(profile, { uid: googleToken.uid, email: googleIdentity.email, name: 'Garden Grower', role: 'farmer' });

  const retry = await request(app, path, { role: 'customer' });
  assert.equal(retry.status, 200);
  assert.deepEqual(retry.body, { success: true, created: false });
  assert.equal(profiles.get(googleToken.uid).role, 'farmer');
});

test('Google profile setup rejects another UID using the email', async () => {
  const authConflict = setup({ emailOwners: [{ uid: googleToken.uid }, { uid: 'existing-password-user' }] });
  const profileConflict = setup({ profile: { other: { email: googleIdentity.email } } });
  for (const { app, profiles } of [authConflict, profileConflict]) {
    assert.equal((await request(app, path, { role: 'customer' })).status, 409);
    assert.equal(profiles.has(googleToken.uid), false);
  }
});

test('Google profile setup requires the Google session, matched provider and an explicit supported role', async () => {
  const passwordSession = setup({ token: { ...googleToken, firebase: { ...googleToken.firebase, sign_in_provider: 'password' } } });
  assert.equal((await request(passwordSession.app, path, { role: 'farmer' })).status, 403);
  const mismatched = setup({ provider: { ...googleIdentity, uid: 'different-subject' } });
  assert.equal((await request(mismatched.app, path, { role: 'farmer' })).status, 403);
  const missingEmail = setup({ provider: { ...googleIdentity, email: undefined } });
  assert.equal((await request(missingEmail.app, path, { role: 'farmer' })).status, 422);
  const { app, profiles } = setup();
  for (const input of [{}, { role: 'admin' }]) {
    assert.equal((await request(app, path, input)).status, 400);
  }
  assert.equal(profiles.size, 0);
});
