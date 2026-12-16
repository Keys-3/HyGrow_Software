import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import express from 'express';
import { createAdminAccountsRouter } from '../routes/adminAccounts.js';
import { manageAccess, managementPage } from '../services/adminManagement.js';
import { createPostgresAccounts, postgresAccountsSchema } from '../services/postgresAccounts.js';
import { postgresMarketplaceSchema } from '../services/postgresMarketplace.js';
import { createPostgresDeviceStore } from '../services/postgresDeviceStore.js';
import { errorHandler } from '../utils/errors.js';
import { request } from './helpers.js';

const actor = randomUUID();
const target = randomUUID();
const suspend = { action: 'suspend', reason: 'security', revision: 0 };

function fixture() {
  const calls = [];
  const pool = {
    async connect() { return this; },
    release() {},
    async query(sql, values) {
      calls.push({ sql, values });
      if (sql.includes('FOR UPDATE')) {
        return { rows: values[0] === target ? [{ suspended_at: null, access_revision: 0 }] : [] };
      }
      if (sql.includes('WITH records')) return { rows: [{ items: [], total: 0 }] };
      return { rows: [] };
    },
  };
  const app = express();
  app.use(createAdminAccountsRouter({ pool, authenticate(req, res, next) {
    const role = req.get('authorization');
    req.user = { uid: actor, role: role === 'device' ? 'admin' : role, hygrowDevice: role === 'device' };
    next();
  } }));
  app.use(errorHandler);
  return {
    calls,
    get: (path, role = 'admin') => request(app, path, undefined, { method: 'GET', headers: { authorization: role } }),
    post: (body, role = 'admin', uid = target) => request(app, '/accounts/' + uid + '/access', body, { headers: { authorization: role } }),
  };
}

test('management requires a human administrator and validates query fields before reading data', async () => {
  const { calls, get, post } = fixture();
  for (const role of ['device', 'farmer', 'customer']) {
    assert.equal((await get('/management/orders', role)).status, 403);
    assert.equal((await post(suspend, role)).status, 403);
  }
  assert.equal((await get('/management/constructor')).status, 404);
  for (const invalid of ['filter=listed', 'page=0', 'page=-1', 'page=1&page=2', 'search=' + 'x'.repeat(101)]) {
    assert.equal((await get('/management/accounts?' + invalid)).status, 400);
  }
  assert.equal(calls.length, 0);
  const page = await get('/management/orders?page=3&filter=open&search=Basil');
  assert.deepEqual(page.body, { items: [], page: 3, total: 0, pageSize: 20 });
  assert.deepEqual(calls[0].values, ['Basil', 'open', 20, 40]);
});

test('access changes reject self, admin targets, unsupported actions, stale state and unexpected fields', async () => {
  const { post, calls } = fixture();
  assert.equal((await post(suspend, 'admin', actor)).status, 404);
  for (const invalid of [{ action: 'promote' }, { reason: 'other' }, { revision: -1 }, { role: 'admin' }]) {
    assert.equal((await post({ ...suspend, ...invalid })).status, 400);
  }
  assert.equal(calls.length, 0);
  assert.equal((await post(suspend, 'admin', randomUUID())).status, 404);
  assert.equal((await post({ ...suspend, revision: 1 })).status, 409);
  assert.equal((await post({ ...suspend, action: 'restore' })).status, 409);
  assert.equal(calls.filter(call => call.sql === 'ROLLBACK').length, 3);
  assert.ok(calls.every(call => !/^(DELETE|UPDATE|INSERT)/.test(call.sql)));
  assert.equal((await post(suspend)).status, 204);
  assert.deepEqual(calls.at(-3).values, [target]);
  assert.deepEqual(calls.at(-2).values, [actor, target, 'suspend', 'security']);
  assert.equal(calls.at(-1).sql, 'COMMIT');
});

test('PostgreSQL directories and access controls preserve other accounts, historical data and login boundaries', {
  skip: !process.env.HYGROW_TEST_POSTGRES_URL,
}, async () => {
  const { Pool } = await import('pg');
  const connectionString = process.env.HYGROW_TEST_POSTGRES_URL;
  const schema = 'management_test_' + randomUUID().replaceAll('-', '');
  const admin = new Pool({ connectionString });
  const pool = new Pool({ connectionString, options: '-c search_path=' + schema });
  try {
    await admin.query('CREATE SCHEMA ' + schema);
    await pool.query(postgresAccountsSchema);
    await pool.query(postgresMarketplaceSchema);
    await createPostgresDeviceStore(pool).initialize();
    const accounts = createPostgresAccounts(pool);
    const credentials = { email: 'buyer@example.test', password: 'Fixture123' };
    const buyer = await accounts.register({ ...credentials, name: 'Buyer', role: 'customer' });
    const grower = await accounts.register({ ...credentials, name: 'Grower', email: 'grower@example.test', role: 'farmer' });
    for (const section of ['accounts', 'inventory', 'orders', 'activity', 'devices', 'crops']) {
      const page = await managementPage(pool, section, {});
      assert.equal(page.total, section === 'accounts' ? 2 : 0);
      assert.doesNotMatch(JSON.stringify(page), /password_hash|token_hash|google_subject|lanKey/);
    }
    const uid = buyer.user.uid;
    const app = express();
    app.use(createAdminAccountsRouter({ pool, authenticate(req, res, next) {
      req.user = { uid: actor, role: req.get('authorization') };
      next();
    } }));
    app.use(errorHandler);
    const book = '/accounts/' + uid + '/addresses';
    const address = { label: 'Home', recipient: 'Buyer', phone: '', address: 'Sample street', city: 'Pune', state: 'MH', pincode: '411001' };
    const change = (role, path = book) => request(app, path, { addresses: [address], revision: 0 },
      { method: 'PATCH', headers: { authorization: role } });
    assert.equal((await change('customer')).status, 403);
    assert.equal((await change('admin', '/accounts/' + grower.user.uid + '/addresses')).status, 409);
    assert.equal((await change('admin')).status, 200);
    assert.equal((await change('admin')).status, 409);
    assert.deepEqual((await accounts.verifyToken(buyer.token)).deliveryAddresses, [address]);
    assert.equal((await request(app, book, undefined, { method: 'GET', headers: { authorization: 'admin' } })).body.account.addressBookRevision, 1);
    await manageAccess(pool, actor, uid, { ...suspend, action: 'revoke' });
    await assert.rejects(accounts.verifyToken(buyer.token), { status: 401 });
    const second = await accounts.login(credentials);
    await manageAccess(pool, actor, uid, { ...suspend, revision: 1 });
    await assert.rejects(accounts.login(credentials), { status: 401 });
    await assert.rejects(accounts.verifyToken(second.token), { status: 401 });
    assert.equal((await managementPage(pool, 'accounts', { filter: 'suspended' })).items[0].id, uid);
    assert.equal((await accounts.verifyToken(grower.token)).uid, grower.user.uid);
    await manageAccess(pool, actor, uid, { ...suspend, action: 'restore', revision: 2 });
    await assert.rejects(accounts.verifyToken(second.token), { status: 401 });
    assert.equal((await accounts.login(credentials)).user.uid, uid);
    assert.equal((await managementPage(pool, 'activity', { filter: 'access' })).total, 3);
  } finally {
    await pool.end();
    await admin.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE');
    await admin.end();
  }
});
