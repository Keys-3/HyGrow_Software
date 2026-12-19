import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { createAccountAccess } from '../middleware/accountAccess.js';
import { createPostgresAccountsRouter } from '../routes/postgresAccounts.js';
import { createPostgresGoogleAccountsRouter } from '../routes/postgresGoogleAccounts.js';
import { request } from './helpers.js';

const token = 'a'.repeat(43);
const headers = { authorization: 'Bearer ' + token };
function fixture(requirePhone, role = 'farmer') {
  const user = { uid: 'test', role, emailVerified: false };
  const session = async () => ({ user, token });
  const accounts = {
    verifyToken: async value => value === token ? user : null,
    saveAddresses: async () => user, login: session, logout: async () => {},
  };
  let verified = false;
  const phoneVerification = { status: async () => ({ verified }) };
  const access = createAccountAccess({ accounts, phoneVerification, requirePhone });
  const app = express();
  const recovery = { requestVerification: async () => ({ verified: user.emailVerified }) };
  app.use('/account', createPostgresAccountsRouter({ accounts, recovery, access, authLimits: [] }));
  app.use('/account', createPostgresGoogleAccountsRouter({ google: { signIn: session, redeemMobile: session }, access, authLimits: [] }));
  app.post('/market', access.authenticate, (req, res) => res.json({ uid: req.user.uid }));
  app.post('/device', access.withDevices({ verify: async () => ({ uid: 'device', hygrowDevice: true }) }),
    (req, res) => res.json({ uid: req.user.uid }));
  return { user, verifyPhone: () => { verified = true; }, call: (path, method = 'POST', auth = headers) =>
    request(app, path, { emailVerified: true, phoneVerified: true }, { headers: auth, method }) };
}

test('unverified sessions can verify and sign out but have no workspace access, including admin and direct APIs', async () => {
  for (const role of ['customer', 'farmer', 'admin']) {
    const { user, call } = fixture(false, role);
    assert.equal((await call('/market', 'POST', {})).status, 401);
    assert.equal((await call('/market')).status, 403);
    assert.equal((await call('/account/addresses', 'PATCH')).status, 403);
    assert.equal((await call('/device')).status, 403);
    assert.equal((await call('/account', 'GET')).body.user.emailVerified, false);
    assert.equal((await call('/account/email/verify')).status, 200);
    assert.equal((await call('/account/logout')).status, 200);
    assert.equal((await call('/device', 'POST', { authorization: 'Bearer hgd1.device' })).body.uid, 'device');
    user.emailVerified = true;
    assert.equal((await call('/market')).status, 200);
    assert.equal((await call('/device')).status, 200);
  }
});

test('optional phone enforcement uses the current proof and is consistent across sign-in paths', async () => {
  const { user, call, verifyPhone } = fixture(true);
  user.emailVerified = true;
  for (const path of ['/account/login', '/account/google', '/account/google/mobile/redeem', '/account']) {
    const result = await call(path, path === '/account' ? 'GET' : 'POST');
    assert.equal(result.body.user.phoneVerificationRequired, true);
    assert.equal(result.body.user.phoneVerified, false);
  }
  assert.equal((await call('/market')).status, 403);
  verifyPhone();
  assert.equal((await call('/market')).status, 200);
  assert.equal((await call('/account', 'GET')).body.user.phoneVerified, true);
});
