import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import test from 'node:test';
import { OAuth2Client } from 'google-auth-library';
import { createPostgresAccounts, postgresAccountsSchema } from '../services/postgresAccounts.js';
import { createPostgresGoogleAccounts } from '../services/postgresGoogleAccounts.js';

const clientId = '123456789-fixture.apps.googleusercontent.com';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const certificate = publicKey.export({ type: 'spki', format: 'pem' });
const sha256 = value => createHash('sha256').update(value).digest('hex');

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

function service(pool, accounts = {}, getRedis) {
  const verifier = new OAuth2Client();
  verifier.getFederatedSignonCertsAsync = async () => ({ format: 'PEM', certs: { fixture: certificate } });
  const pending = new Map();
  const redis = {
    async set(key, value, options) {
      assert.deepEqual(options, { expiration: { type: 'EX', value: 300 }, condition: 'NX' });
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
  return createPostgresGoogleAccounts({ pool, getRedis: getRedis ?? (async () => redis), accounts, clientId, verifier });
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
  assert.deepEqual(queries.at(-1).values, ['farmer@example.test']);
});

test('Google returns unavailable when Redis cannot issue a one-time challenge', async () => {
  const google = service({}, {}, async () => { throw new Error('fixture Redis unavailable'); });
  await assert.rejects(google.challenge(), { status: 503 });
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
      name: 'Farmer', email: 'farmer@example.test', role: 'farmer', password: 'fixture-password-only',
    });
    assert.equal(passwordAccount.user.hasPassword, true);
    assert.equal(passwordAccount.user.googleLinked, false);
    await assert.rejects(google.signIn(await proof(google)), { status: 409 });
    await assert.rejects(google.link(passwordAccount.token, await proof(google, { email: 'wrong@example.test' })), { status: 409 });
    const linked = await google.link(passwordAccount.token, await proof(google));
    assert.equal(linked.uid, passwordAccount.user.uid);
    assert.equal(linked.googleLinked, true);
    assert.equal((await accounts.verifyToken(passwordAccount.token)).googleLinked, true);
    const linkedSignIn = await google.signIn(await proof(google));
    assert.equal(linkedSignIn.user.uid, passwordAccount.user.uid);
    assert.equal((await google.unlink(passwordAccount.token)).googleLinked, false);
    await assert.rejects(google.signIn(await proof(google)), { status: 409 });

    const fields = { sub: 'customer-subject', email: 'customer@example.test' };
    await assert.rejects(google.signIn(await proof(google, fields)), { status: 404 });
    const signup = await google.signIn({ ...await proof(google, fields), role: 'customer' });
    assert.equal(signup.user.role, 'customer');
    assert.equal(signup.user.hasPassword, false);
    assert.equal(signup.user.googleLinked, true);
    assert.equal((await accounts.verifyToken(signup.token)).uid, signup.user.uid);
    const stored = await pool.query('SELECT token_hash FROM hygrow_account_sessions WHERE account_uid = $1', [signup.user.uid]);
    assert.deepEqual(stored.rows, [{ token_hash: sha256(signup.token) }]);
    await assert.rejects(google.unlink(signup.token), { status: 409 });
    await assert.rejects(pool.query('UPDATE hygrow_accounts SET google_subject = NULL WHERE uid = $1', [signup.user.uid]), { code: '23514' });
    const signedIn = await google.signIn({ ...await proof(google, fields), role: 'farmer' });
    assert.equal(signedIn.user.role, 'customer');
    assert.equal(signedIn.user.uid, signup.user.uid);

    const password = 'fixture-initial-password';
    const changedPassword = 'fixture-replacement-password';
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
    await assert.rejects(google.setPassword(signup.token, setup), { status: 401 });
    await assert.rejects(google.setPassword(signup.token, {
      ...await proof(google, fields), password: changedPassword,
    }), { status: 409 });
    const passwordSession = await login(password);
    assert.equal(passwordSession.user.uid, signup.user.uid);

    await assert.rejects(accounts.changePassword(passwordSession.token, {
      currentPassword: 'fixture-incorrect-password', password: changedPassword,
    }), { status: 403 });
    await assert.rejects(login(changedPassword), { status: 401 });
    const changed = await accounts.changePassword(passwordSession.token, { currentPassword: password, password: changedPassword });
    assert.equal(changed.uid, signup.user.uid);
    await assert.rejects(login(password), { status: 401 });
    const currentSession = await login(changedPassword);
    assert.equal(currentSession.user.uid, signup.user.uid);
    assert.equal((await google.unlink(currentSession.token)).googleLinked, false);
    await assert.rejects(google.signIn(await proof(google, fields)), { status: 409 });
    assert.equal((await login(changedPassword)).user.uid, signup.user.uid);
  } finally {
    await pool.end();
    try {
      if (schemaCreated) await admin.query(`DROP SCHEMA ${schema} CASCADE`);
    } finally {
      await admin.end();
    }
  }
});
