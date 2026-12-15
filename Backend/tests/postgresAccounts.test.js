import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';
import express from 'express';
import { hashPassword, checkedAddresses, createPostgresAccounts, postgresAccountsSchema } from '../services/postgresAccounts.js';
import { createPostgresAccountsRouter } from '../routes/postgresAccounts.js';
import { errorHandler } from '../utils/errors.js';
import { request } from './helpers.js';

const defaultAccount = {
  email: 'Grower@Example.test', password: 'Grower12', name: 'Grower', role: 'farmer', phone: '+91 55501',
};

function fixture({ onRegistered, adminSignupPasskey } = {}) {
  let now = new Date('2026-11-30T02:00:00.000Z');
  const accounts = new Map();
  const sessions = new Map();
  const pool = {
    async query(statement, params) {
      if (typeof statement === 'string') {
        assert.match(statement, /SELECT 1 FROM hygrow_account_sessions/);
        return { rows: sessions.get(params[0])?.expiresAt > params[1] ? [{ '?column?': 1 }] : [] };
      }
      const { name, values } = statement;
      let account;
      let session;
      const [first, second, third, fourth, fifth, sixth, seventh, eighth] = values;
      switch (name) {
        case 'hygrow-account-register':
          if (accounts.has(second)) return { rows: [] };
          account = { uid: first, email: second, name: third, phone: fourth, role: fifth, password_hash: sixth, created_at: seventh,
            profile_details: JSON.parse(values[9]) };
          accounts.set(account.email, account);
          sessions.set(eighth, { uid: account.uid, expiresAt: values[8] });
          break;
        case 'hygrow-account-login-lookup':
          account = accounts.get(first);
          break;
        case 'hygrow-account-login-session':
          account = [...accounts.values()].find(row => row.uid === first && row.password_hash === second);
          if (account) sessions.set(third, { uid: first, expiresAt: fifth });
          break;
        case 'hygrow-account-verify':
        case 'hygrow-account-update':
          session = sessions.get(first);
          if (session?.expiresAt > second) account = [...accounts.values()].find(row => row.uid === session.uid);
          if (account && name === 'hygrow-account-update') {
            if (fifth && account.phone !== sixth) return { rows: [] };
            if (third) account.name = fourth;
          }
          break;
        case 'hygrow-account-logout':
          sessions.delete(first);
          break;
        default:
          throw new Error(`Unexpected query ${name}`);
      }
      return { rows: account ? [{ ...account }] : [] };
    },
  };
  const service = createPostgresAccounts(pool, { now: () => now, sessionLifetimeMs: 60_000, onRegistered, adminSignupPasskey });
  const app = express();
  app.use(createPostgresAccountsRouter({ accounts: service }));
  app.use(errorHandler);
  const send = (path, body, { method = 'POST', token } = {}) =>
    request(app, path, body, { method, headers: token ? { authorization: `Bearer ${token}` } : {} });
  return { send, service, accounts, sessions, expire: () => { now = new Date(now.getTime() + 60_000); } };
}

test('password signup needs mixed case and a digit, and existing passwords still work', async () => {
  const { send, accounts } = fixture();
  for (const password of ['Sample1', 'green123', 'GREEN123', 'Greenery', 'Green!!@', 'Aa1🌿🌿🌿']) {
    assert.equal((await send('/register', { ...defaultAccount, password })).status, 400);
  }
  assert.equal(accounts.size, 0);
  const saved = await send('/register', defaultAccount);
  assert.equal(saved.status, 201);
  const oldPassword = '12345678';
  accounts.get(saved.body.user.email).password_hash = await hashPassword(oldPassword);
  assert.equal((await send('/login', { email: defaultAccount.email, password: oldPassword })).status, 200);
});

test('registration creates an empty account and stores password and session digests only', async () => {
  const { send, accounts, sessions } = fixture();
  for (const email of ['invalid-email', 'a..b@example.test', 'a@-example.test', 'a@example..test']) {
    assert.equal((await send('/register', { ...defaultAccount, email })).status, 400, email);
  }
  assert.equal((await send('/register', { ...defaultAccount, password: '1234567' })).status, 400);
  const response = await send('/register', defaultAccount);
  assert.equal(response.status, 201);
  const { user, token, expiresAt } = response.body;
  assert.deepEqual(user, {
    uid: user.uid, email: 'grower@example.test', name: 'Grower', phone: '+91 55501', role: 'farmer', createdAt: '2026-11-30T02:00:00.000Z',
    hasPassword: true, googleLinked: false, emailVerified: false,
  });
  assert.match(user.uid, /^[\da-f-]{36}$/);
  assert.match(token, /^[\w-]{43}$/);
  assert.equal(expiresAt, '2026-11-30T02:01:00.000Z');
  assert.match(accounts.get(user.email).password_hash, /^scrypt-v1\$[\da-f]{32}\$[\da-f]{128}$/);
  assert.equal(sessions.has(token), false);
  assert.equal(sessions.get(createHash('sha256').update(token).digest('hex')).uid, user.uid);
  assert.equal(JSON.stringify(response.body).includes(defaultAccount.password), false);
});

test('PostgreSQL persists optional signup details and merges subsequent address edits', {
  skip: !process.env.HYGROW_TEST_POSTGRES_URL,
}, async () => {
  const { Pool } = await import('pg');
  const connectionString = process.env.HYGROW_TEST_POSTGRES_URL;
  const schema = 'account_test_' + randomUUID().replaceAll('-', '');
  const admin = new Pool({ connectionString });
  const pool = new Pool({ connectionString, options: '-c search_path=' + schema });
  let created = false;
  try {
    await admin.query('CREATE SCHEMA ' + schema);
    created = true;
    await pool.query(postgresAccountsSchema);
    const accounts = createPostgresAccounts(pool);
    const registration = await accounts.register(defaultAccount);
    assert.equal(registration.user.profileDetails, undefined);
    const login = await accounts.login({ email: defaultAccount.email, password: defaultAccount.password });
    assert.equal(login.user.uid, registration.user.uid);
    assert.equal(login.user.email, defaultAccount.email.toLowerCase());
    assert.notEqual(login.token, registration.token);
    const buyer = await accounts.register({ ...defaultAccount, email: 'buyer@example.test', role: 'customer',
      profileDetails: { address: ' 123 Market Road ', city: 'Pune', state: 'Maharashtra', pincode: '411001' } });
    assert.equal(buyer.user.profileDetails.address, '123 Market Road');
    await accounts.update(buyer.token, { profileDetails: { address: '456 Market Road', pincode: '' } });
    assert.deepEqual((await accounts.verifyToken(buyer.token)).profileDetails,
      { address: '456 Market Road', city: 'Pune', state: 'Maharashtra' });
    assert.equal((await accounts.verifyToken(registration.token)).profileDetails, undefined);
    const home = { label:'Home', recipient:'Fixture', phone:'', address:'Test street', city:'Pune', state:'Maharashtra', pincode:'411001' };
    const book = await accounts.saveAddresses(buyer.token, { addresses:[home], revision:0 });
    assert.deepEqual(book.deliveryAddresses, [home]);
    assert.equal(book.addressBookRevision, 1);
    await assert.rejects(accounts.saveAddresses(buyer.token, { addresses:[], revision:0 }), { status:409 });
    await assert.rejects(accounts.saveAddresses(registration.token, { addresses:[home], revision:0 }), { status:403 });
    await accounts.update(registration.token, { profileDetails: { farm_name: 'North Farm', farm_location: 'Pune' } });
    assert.equal((await accounts.verifyToken(registration.token)).profileDetails.farm_name, 'North Farm');
  } finally {
    await pool.end();
    if (created) await admin.query('DROP SCHEMA ' + schema + ' CASCADE');
    await admin.end();
  }
});

test('duplicates and unsupported roles cannot create competing accounts', async () => {
  const registrations = [];
  const { send, accounts, sessions } = fixture({ onRegistered: account => registrations.push(account) });
  const results = await Promise.all([
    send('/register', defaultAccount),
    send('/register', { ...defaultAccount, email: defaultAccount.email.toLowerCase(), role: 'customer' }),
  ]);
  assert.deepEqual(results.map(response => response.status).sort(), [201, 409]);
  assert.equal(accounts.size, 1);
  assert.equal(sessions.size, 1);
  assert.equal((await send('/register', { ...defaultAccount, role: 'unknown' })).status, 400);
  assert.equal((await send('/register', { ...defaultAccount, uid: 'chosen-id' })).status, 400);
  assert.equal(registrations.length, 1);
  assert.deepEqual(registrations[0], { email: 'grower@example.test', name: 'Grower', role: accounts.get('grower@example.test').role });
});

test('admin registration requires the configured passkey and returns an admin session', async () => {
  const admin = { ...defaultAccount, email: 'administrator@example.test', role: 'admin' };
  const adminSignupPasskey = 'fixture-admin-invitation';
  const disabled = fixture();
  assert.equal((await disabled.send('/register', { ...admin, adminPasskey: adminSignupPasskey })).status, 403);

  const { send, accounts } = fixture({ adminSignupPasskey });
  assert.equal((await send('/register', admin)).status, 403);
  assert.equal((await send('/register', { ...admin, adminPasskey: 'wrong' })).status, 403);
  assert.equal((await send('/register', { ...defaultAccount, adminPasskey: adminSignupPasskey })).status, 400);
  assert.equal(accounts.size, 0);

  const result = await send('/register', { ...admin, adminPasskey: adminSignupPasskey });
  assert.equal(result.status, 201);
  assert.equal(result.body.user.role, 'admin');
  assert.equal((await send('/register', { ...admin, email: ' ADMINISTRATOR@EXAMPLE.TEST ', adminPasskey: adminSignupPasskey })).status, 409);
  assert.equal(JSON.stringify(result.body).includes(adminSignupPasskey), false);
  const login = await send('/login', { email: admin.email, password: admin.password });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.role, 'admin');
});

test('login uses the same response for wrong credentials and unknown email', async () => {
  const { send } = fixture();
  const { body: first } = await send('/register', defaultAccount);
  const wrong = await send('/login', { email: defaultAccount.email, password: 'incorrect' });
  const unknown = await send('/login', { email: 'unknown@example.test', password: 'incorrect' });
  assert.deepEqual(wrong, unknown);
  assert.equal(wrong.status, 401);
  const { status, body: next } = await send('/login', { email: defaultAccount.email, password: defaultAccount.password });
  assert.equal(status, 200);
  assert.equal(next.user.uid, first.user.uid);
  assert.notEqual(next.token, first.token);
});

test('simultaneous device logins keep independent sessions and logging out affects only that device', async () => {
  const { send } = fixture();
  const { body: browser } = await send('/register', defaultAccount);
  const devices = await Promise.all([1, 2].map(() => send('/login', {
    email: defaultAccount.email, password: defaultAccount.password,
  })));
  const tokens = [browser.token, ...devices.map(device => device.body.token)];
  assert.equal(new Set(tokens).size, 3);
  for (const token of tokens) {
    const response = await send('/', {}, { method: 'GET', token });
    assert.equal(response.status, 200);
    assert.equal(response.body.user.uid, browser.user.uid);
  }
  await send('/logout', {}, { token: tokens[1] });
  assert.equal((await send('/', {}, { method: 'GET', token: tokens[1] })).status, 401);
  for (const token of [tokens[0], tokens[2]]) {
    assert.equal((await send('/', {}, { method: 'GET', token })).status, 200);
  }
});

test('generic profile updates cannot alter account identity or recovery contacts', async () => {
  const { send, service } = fixture();
  const { body: first } = await send('/register', defaultAccount);
  const { body: other } = await send('/register', { ...defaultAccount, email: 'buyer@example.test', role: 'customer' });
  const access = { method: 'PATCH', token: first.token };
  assert.equal((await send('/', { name: 'Move', role: 'customer', uid: other.user.uid }, access)).status, 400);
  assert.equal((await send('/', { email: 'changed@example.test' }, access)).status, 400);
  assert.equal((await send('/', { name: 'Move', phone: null }, access)).status, 403);
  assert.equal((await service.verifyToken(first.token)).name, first.user.name);
  const { status, body } = await send('/', { name: ' Renamed ', phone: first.user.phone }, access);
  assert.equal(status, 200);
  assert.deepEqual(body.user, { ...first.user, name: 'Renamed' });
  assert.equal((await service.verifyToken(first.token)).name, 'Renamed');
  assert.deepEqual((await send('/', {}, { method: 'GET', token: other.token })).body.user, other.user);
});

test('sign-ins on separate devices coexist and logout revokes only the current session', async () => {
  const { send, expire } = fixture();
  const { body: first } = await send('/register', defaultAccount);
  const login = () => send('/login', { email: defaultAccount.email, password: defaultAccount.password });
  const [second, third] = await Promise.all([login(), login()]);
  assert.equal(second.status, 200);
  assert.equal(third.status, 200);
  const tokens = [first.token, second.body.token, third.body.token];
  assert.equal(new Set(tokens).size, 3);
  const session = token => send('/', undefined, { method: 'GET', token });
  for (const token of tokens) {
    const response = await session(token);
    assert.equal(response.status, 200);
    assert.equal(response.body.user.uid, first.user.uid);
  }
  assert.equal((await send('/logout', {}, { token: first.token })).status, 200);
  assert.equal((await send('/logout', {}, { token: first.token })).status, 200);
  assert.equal((await session(first.token)).status, 401);
  assert.equal((await session(second.body.token)).status, 200);
  assert.equal((await session(third.body.token)).status, 200);
  expire();
  assert.equal((await session(second.body.token)).status, 401);
  assert.equal((await send('/', { name: 'Late' }, { method: 'PATCH', token: second.body.token })).status, 401);
  assert.equal((await session('not-a-valid-format')).status, 401);
});

test('delivery addresses are validated and require the current owner session', async () => {
  const store = createPostgresAccounts({ query: () => assert.fail('No unauthenticated writes') });
  const valid = { label:' Home ', recipient:'Example', address:'123 Road', city:'Pune', state:'Maharashtra', pincode:'411001' };
  await assert.rejects(store.saveAddresses(undefined,{ addresses:[valid], revision:0 }), { status:401 });
  assert.equal(checkedAddresses([valid])[0].label, 'Home');
  for (const invalid of [[{ ...valid, uid:'other' }], [{ ...valid, city:'' }], [{ ...valid, phone:'word' }], Array(11).fill(valid)]) {
    assert.throws(() => checkedAddresses(invalid), { status:400 });
  }
});
