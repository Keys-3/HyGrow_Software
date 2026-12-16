import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import test from 'node:test';
import express from 'express';
import { OAuth2Client } from 'google-auth-library';
import { createPostgresGoogleAccountsRouter } from '../routes/postgresGoogleAccounts.js';
import { createPostgresAccounts, postgresAccountsSchema } from '../services/postgresAccounts.js';
import { createPostgresGoogleAccounts } from '../services/postgresGoogleAccounts.js';
import { errorHandler, HttpError } from '../utils/errors.js';
import { request } from './helpers.js';

const clientId = '123456789-fixture.apps.googleusercontent.com';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const certificate = publicKey.export({ type: 'spki', format: 'pem' });
const sha256 = value => createHash('sha256').update(value).digest('hex');
const codeChallenge = value => createHash('sha256').update(value).digest('base64url');

function googleToken(nonce, fields = {}) {
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    iss: 'https://accounts.google.com', aud: clientId, iat: now, exp: now + 180,
    sub: '123secure', email: 'Farmer@Example.test', email_verified: true, name: 'Grower', nonce, ...fields,
  };
  const content = encode({ alg: 'RS256', kid: 'fixture' }) + '.' + encode(payload);
  return content + '.' + sign('sha256', Buffer.from(content), privateKey).toString('base64url');
}

function service(pool, accounts = {}, getRedis, onRegistered) {
  const verifier = new OAuth2Client();
  verifier.getFederatedSignonCertsAsync = async () => ({ format: 'PEM', certs: { fixture: certificate } });
  const pending = new Map();
  const redis = {
    async set(key, value, options) {
      const ttl = key.startsWith('hygrow:google:mobile:') ? 180 : 300;
      assert.deepEqual(options, { expiration: { type: 'EX', value: ttl }, condition: 'NX' });
      if (pending.has(key)) return null;
      pending.set(key, value);
      return 'OK';
    },
    async getDel(key) {
      const value = pending.get(key) ?? null;
      pending.delete(key);
      return value;
    },
  };
  return createPostgresGoogleAccounts({ pool, getRedis: getRedis ?? (async () => redis), accounts, clientId, verifier, onRegistered });
}

async function proof(google, fields = {}) {
  const challenge = await google.challenge();
  assert.equal(challenge.clientId, clientId);
  return { nonce: challenge.nonce, credential: googleToken(challenge.nonce, fields) };
}

test('only a signed Google credential with matching audience, verified email, and nonce is accepted', async () => {
  const queries = [];
  const google = service({ async query(query) { queries.push(query.name); return { rows: [] }; } });
  for (const fields of [{ aud: 'wrong-client' }, { email_verified: false }, { nonce: 'wrong-nonce' }]) {
    await assert.rejects(google.signIn(await proof(google, fields)), { status: 401 });
  }
  const valid = await proof(google);
  const [header, payload, signature] = valid.credential.split('.');
  const corrupted = (signature[0] === 'a' ? 'b' : 'a') + signature.slice(1);
  await assert.rejects(google.signIn({ ...valid, credential: [header, payload, corrupted].join('.') }), { status: 401 });
  assert.deepEqual(queries, []);
  const attempts = await Promise.allSettled([google.signIn(valid), google.signIn(valid)]);
  assert.deepEqual(attempts.map(attempt => attempt.reason.status).sort(), [401, 404]);
  assert.deepEqual(queries, ['hygrow-google-login-session', 'hygrow-google-email-exists']);
});

test('an email match cannot link Google or silently create a login session', async () => {
  const queries = [];
  const google = service({ async query(query) {
    queries.push(query);
    return { rows: query.name === 'hygrow-google-email-exists' ? [{}] : [] };
  } });
  for (const role of [{}, { role: 'customer' }]) {
    await assert.rejects(google.signIn({ ...await proof(google), ...role }), error => error.status === 409 && /link Google in Settings/.test(error.message));
  }
  assert.equal(queries.filter(query => query.name === 'hygrow-google-register-session').length, 0);
  assert.deepEqual(queries.at(-1).values, ['farmer@example.test', '123secure']);
});

test('Google cannot create a login or a duplicate account for a suspended identity', async () => {
  const google = service({ async query(query) {
    if (query.name === 'hygrow-google-login-session') {
      assert.match(query.text, /suspended_at IS NULL/);
      return { rows: [] };
    }
    assert.equal(query.name, 'hygrow-google-email-exists');
    return { rows: [{ suspended_at: new Date() }] };
  } });
  await assert.rejects(google.signIn({ ...await proof(google), role: 'customer' }), { status: 403 });
});

test('Google returns unavailable when Redis cannot issue a one-time challenge', async () => {
  const google = service({}, {}, async () => { throw new Error('fixture Redis unavailable'); });
  await assert.rejects(google.challenge(), { status: 503 });
});

test('Google welcome hook is called for the account insert and skipped for subsequent sessions', async () => {
  const registrations = [];
  let row;
  const google = service({ async query({ name, values }) {
    if (name === 'hygrow-google-register-session') {
      const [uid, email, accountName, role, googleSubject, createdAt] = values;
      row = { uid, email, name: accountName, role, google_subject: googleSubject, created_at: createdAt };
    }
    return { rows: row ? [row] : [] };
  } }, {}, undefined, account => registrations.push(account));
  const first = await google.signIn({ ...await proof(google), role: 'farmer' });
  const next = await google.signIn(await proof(google));
  assert.equal(next.user.uid, first.user.uid);
  assert.deepEqual(registrations, [{ email: 'farmer@example.test', name: 'Grower', role: 'farmer' }]);
});

test('mobile Google authorization defers account access and allows one correct verifier only', async () => {
  const queries = [];
  const google = service({ async query(query) { queries.push(query.name); return { rows: [] }; } });
  const verifier = 'c'.repeat(43);
  const challenge = codeChallenge(verifier);
  await assert.rejects(google.authorizeMobile({ challenge, ...await proof(google, { nonce: 'wrong' }) }), { status: 401 });
  const authorization = { challenge, ...await proof(google) };
  await assert.rejects(google.authorizeMobile({ ...authorization, role: 'admin' }), { status: 400 });
  await assert.rejects(google.authorizeMobile({ ...authorization, challenge: 'weak' }), { status: 400 });
  const { code } = await google.authorizeMobile(authorization);
  assert.match(code, /^[A-Za-z0-9_-]{43}$/);
  assert.deepEqual(queries, []);
  await assert.rejects(google.authorizeMobile(authorization), { status: 401 });
  await assert.rejects(google.redeemMobile({ code, verifier: 'bad' }), { status: 400 });
  await assert.rejects(google.redeemMobile({ code, verifier: 'b'.repeat(43) }), { status: 401 });
  await assert.rejects(google.redeemMobile({ code, verifier, role: 'farmer' }), { status: 400 });
  assert.deepEqual(queries, []);
  const attempts = await Promise.allSettled([google.redeemMobile({ code, verifier }), google.redeemMobile({ code, verifier })]);
  assert.deepEqual(attempts.map(result => result.reason.status).sort(), [401, 404]);
  assert.deepEqual(queries, ['hygrow-google-login-session', 'hygrow-google-email-exists']);
});

test('mobile Google router returns only an authorization code before redemption', async () => {
  const app = express();
  const session = { user: { uid: 'fixture' }, token: 'fixture-token', expiresAt: '2027-01-01T00:00:00Z' };
  const google = {
    async authorizeMobile(input) { assert.deepEqual(input, { credential: 'fixture' }); return { code: 'fixture-code' }; },
    async redeemMobile(input) { assert.deepEqual(input, { code: 'fixture-code', verifier: 'fixture' }); return session; },
  };
  app.use('/api/account', createPostgresGoogleAccountsRouter({ google, authLimits: [] }));
  app.use(errorHandler);
  const auth = await request(app, '/api/account/google/mobile/authorize', { credential: 'fixture' });
  assert.deepEqual(auth, { status: 200, body: { code: 'fixture-code' } });
  const redemption = await request(app, '/api/account/google/mobile/redeem', { code: 'fixture-code', verifier: 'fixture' });
  assert.deepEqual(redemption, { status: 200, body: session });
});

test('mobile password proof requires a session, accepts only its verifier and cannot start a login', async () => {
  const password = '12345678';
  const token = 'a'.repeat(43);
  const verifier = 'c'.repeat(43);
  const challenge = codeChallenge(verifier);
  const google = service({ async query() { assert.fail('Password verification must not issue a session'); } }, {
    async verifyToken(currentToken) {
      if (currentToken !== token) throw new HttpError(401, 'Sign in to continue.');
    },
    async changePassword(currentToken, input, subject) {
      assert.equal(currentToken, token);
      assert.deepEqual(input, { password });
      assert.equal(subject, '123secure');
      return { uid: 'existing-account', hasPassword: true };
    },
  });
  const request = { ...await proof(google), challenge, purpose: 'password' };
  await assert.rejects(google.authorizeMobile({ ...request, role: 'farmer' }), { status: 400 });
  const { code } = await google.authorizeMobile(request);
  await assert.rejects(google.redeemMobile({ code, verifier }), { status: 401 });
  await assert.rejects(google.setPassword(undefined, { code, verifier, password }), { status: 401 });
  await assert.rejects(google.setPassword(token, { code, verifier: 'd'.repeat(43), password }), { status: 401 });
  await assert.rejects(google.setPassword(token, { code, verifier, password: '1234567' }), { status: 400 });
  const signInProof = await google.authorizeMobile({ ...await proof(google), challenge });
  await assert.rejects(google.setPassword(token, { ...signInProof, verifier, password }), { status: 401 });
  assert.deepEqual(await google.setPassword(token, { code, verifier, password }), { uid: 'existing-account', hasPassword: true });
  await assert.rejects(google.setPassword(token, { code, verifier, password }), { status: 401 });
});

test('Google signup and explicit linking share PostgreSQL sessions and prevent removing the last credential', {
  skip: !process.env.HYGROW_TEST_POSTGRES_URL,
}, async () => {
  const { Pool } = await import('pg');
  const connectionString = process.env.HYGROW_TEST_POSTGRES_URL;
  const schema = `google_test_${randomUUID().replaceAll('-', '')}`;
  const admin = new Pool({ connectionString });
  const pool = new Pool({ connectionString, options: `-c search_path=${schema}` });
  let schemaCreated = false;
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    schemaCreated = true;
    await pool.query(postgresAccountsSchema);
    await pool.query(postgresAccountsSchema);
    const accounts = createPostgresAccounts(pool);
    const google = service(pool, accounts);
    const passwordAccount = await accounts.register({
      name: 'Farmer', email: 'farmer@example.test', role: 'farmer', password: 'Fixture-password-1',
    });
    assert.equal(passwordAccount.user.hasPassword, true);
    assert.equal(passwordAccount.user.googleLinked, false);
    await assert.rejects(google.signIn(await proof(google)), { status: 409 });
    await assert.rejects(google.link(passwordAccount.token, await proof(google, { email: 'wrong@example.test' })), { status: 409 });
    const linked = await google.link(passwordAccount.token, await proof(google));
    assert.equal(linked.uid, passwordAccount.user.uid);
    assert.equal(linked.googleLinked, true);
    assert.equal(linked.emailVerified, false);
    assert.equal((await accounts.verifyToken(passwordAccount.token)).googleLinked, true);
    const linkedSignIn = await google.signIn(await proof(google));
    assert.equal(linkedSignIn.user.uid, passwordAccount.user.uid);
    assert.equal((await google.unlink(passwordAccount.token)).googleLinked, false);
    await assert.rejects(google.signIn(await proof(google)), { status: 409 });

    const fields = { sub: 'customer-subject', email: 'customer@example.test', hd: 'example.test' };
    await assert.rejects(google.signIn(await proof(google, fields)), { status: 404 });
    const signup = await google.signIn({ ...await proof(google, fields), role: 'customer' });
    assert.equal(signup.user.role, 'customer');
    assert.equal(signup.user.hasPassword, false);
    assert.equal(signup.user.googleLinked, true);
    assert.equal(signup.user.emailVerified, true);
    await assert.rejects(google.reauthenticate(signup.token, await proof(google, { ...fields, sub: 'different-google-account' })), { status: 403 });
    await google.reauthenticate(signup.token, await proof(google, fields));
    assert.equal((await pool.query('SELECT reauthenticated_at IS NOT NULL AS recent FROM hygrow_account_sessions WHERE account_uid = $1',
      [signup.user.uid])).rows[0].recent, true);
    assert.equal((await accounts.verifyToken(signup.token)).uid, signup.user.uid);
    const stored = await pool.query('SELECT token_hash FROM hygrow_account_sessions WHERE account_uid = $1', [signup.user.uid]);
    assert.deepEqual(stored.rows, [{ token_hash: sha256(signup.token) }]);
    await assert.rejects(google.unlink(signup.token), { status: 409 });
    await assert.rejects(pool.query('UPDATE hygrow_accounts SET google_subject = NULL WHERE uid = $1', [signup.user.uid]), { code: '23514' });
    const signedIn = await google.signIn({ ...await proof(google, fields), role: 'farmer' });
    assert.equal(signedIn.user.role, 'customer');
    assert.equal(signedIn.user.uid, signup.user.uid);

    const password = '12345678';
    const changedPassword = '87654321';
    const login = value => accounts.login({ email: fields.email, password: value });
    await assert.rejects(accounts.changePassword(signup.token, { currentPassword: password, password }), { status: 409 });
    await assert.rejects(google.setPassword(signup.token, {
      ...await proof(google, { ...fields, sub: 'another-google-subject' }), password,
    }), { status: 403 });
    await assert.rejects(login(password), { status: 401 });

    const setup = { ...await proof(google, fields), password };
    const passwordEnabled = await google.setPassword(signup.token, setup);
    assert.equal(passwordEnabled.uid, signup.user.uid);
    assert.equal(passwordEnabled.hasPassword, true);
    assert.equal(passwordEnabled.googleLinked, true);
    await assert.rejects(accounts.verifyToken(signedIn.token), { status: 401 });
    await assert.rejects(google.setPassword(signup.token, setup), { status: 401 });
    await assert.rejects(google.setPassword(signup.token, {
      ...await proof(google, fields), password: changedPassword,
    }), { status: 409 });
    const passwordSession = await login(password);
    assert.equal(passwordSession.user.uid, signup.user.uid);

    await assert.rejects(accounts.changePassword(passwordSession.token, {
      currentPassword: 'fixture-incorrect-password', password: changedPassword,
    }), { status: 403 });
    await assert.rejects(accounts.changePassword(passwordSession.token, {
      currentPassword: password, password: '1234567',
    }), { status: 400 });
    await assert.rejects(login(changedPassword), { status: 401 });
    const changed = await accounts.changePassword(passwordSession.token, { currentPassword: password, password: changedPassword });
    assert.equal(changed.uid, signup.user.uid);
    assert.equal((await accounts.verifyToken(passwordSession.token)).uid, signup.user.uid);
    await assert.rejects(accounts.verifyToken(signup.token), { status: 401 });
    await assert.rejects(login(password), { status: 401 });
    const currentSession = await login(changedPassword);
    assert.equal(currentSession.user.uid, signup.user.uid);
    assert.equal((await google.unlink(currentSession.token)).googleLinked, false);
    await assert.rejects(google.signIn(await proof(google, fields)), { status: 409 });
    assert.equal((await login(changedPassword)).user.uid, signup.user.uid);

    const verifier = 'a1'.repeat(32);
    const mobile = { sub: 'mobile-farmer-subject', email: 'new-farmer@example.test' };
    const mobileSignup = await google.authorizeMobile({ ...await proof(google, mobile), challenge: codeChallenge(verifier), role: 'farmer' });
    assert.equal((await pool.query('SELECT uid FROM hygrow_accounts WHERE email = $1', [mobile.email])).rowCount, 0);
    const mobileSession = await google.redeemMobile({ ...mobileSignup, verifier });
    assert.equal(mobileSession.user.role, 'farmer');
    assert.equal(mobileSession.user.email, mobile.email);
    assert.equal((await accounts.verifyToken(mobileSession.token)).uid, mobileSession.user.uid);
    await assert.rejects(google.redeemMobile({ ...mobileSignup, verifier }), { status: 401 });
    const mobileLogin = await google.authorizeMobile({ ...await proof(google, mobile), challenge: codeChallenge(verifier) });
    const secondMobileSession = await google.redeemMobile({ ...mobileLogin, verifier });
    assert.equal(secondMobileSession.user.uid, mobileSession.user.uid);
    const authorizePassword = async (fields = mobile) => google.authorizeMobile({
      ...await proof(google, fields), challenge: codeChallenge(verifier), purpose: 'password',
    });
    const wrongGoogle = await authorizePassword({ ...mobile, sub: 'other-google-subject' });
    await assert.rejects(google.setPassword(mobileSession.token, { ...wrongGoogle, verifier, password }), { status: 403 });
    await assert.rejects(accounts.login({ email: mobile.email, password }), { status: 401 });
    const passwordProof = await authorizePassword();
    const updatedMobile = await google.setPassword(mobileSession.token, { ...passwordProof, verifier, password });
    assert.equal(updatedMobile.uid, mobileSession.user.uid);
    assert.equal(updatedMobile.hasPassword, true);
    assert.equal(updatedMobile.googleLinked, true);
    await assert.rejects(accounts.verifyToken(secondMobileSession.token), { status: 401 });
    assert.equal((await accounts.verifyToken(mobileSession.token)).uid, mobileSession.user.uid);
    assert.equal((await accounts.login({ email: mobile.email, password })).user.uid, mobileSession.user.uid);
  } finally {
    await pool.end();
    try {
      if (schemaCreated) await admin.query(`DROP SCHEMA ${schema} CASCADE`);
    } finally {
      await admin.end();
    }
  }
});
