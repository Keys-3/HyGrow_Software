import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { createAdminAccountsRouter } from '../routes/adminAccounts.js';
import { errorHandler } from '../utils/errors.js';
import { request } from './helpers.js';

const farmer = { uid: '11111111-1111-4111-8111-111111111111', role: 'farmer', name: 'Farmer', email: 'farmer@example.test' };
const buyer = { uid: '22222222-2222-4222-8222-222222222222', role: 'customer', name: 'Buyer', email: 'buyer@example.test' };

function fixture() {
  const calls = [];
  const subjects = [farmer, buyer];
  const pool = {
    async query(sql, [first, second]) {
      if (sql.includes('WHERE uid =')) return { rows: subjects.filter(row => row.uid === first && second.includes(row.role)) };
      return { rows: subjects.filter(row => first.includes(row.role) && row.email.includes(second)) };
    },
  };
  const app = express();
  app.use('/admin', createAdminAccountsRouter({
    pool,
    authenticate(req, res, next) {
      const role = req.get('Authorization');
      if (!role) return res.status(401).end();
      req.user = { uid: 'administrator', role: role === 'device' ? 'admin' : role, hygrowDevice: role === 'device' };
      next();
    },
    marketplace: {
      async orders(account) {
        calls.push(account.uid);
        return [{ id: 'order', status: 'pending', shipping_address: 'Private address', items: [{ product_name: 'Basil', quantity: 2, unit: 'kg' }] }];
      },
    },
    devices: {
      async devices(uid) {
        calls.push(uid);
        return [{ deviceId: 'board-one', name: 'Board', lanKey: 'private-key', firebaseUid: 'private-device-identity' }];
      },
    },
  }));
  app.use((_req, res) => res.status(404).json({ message: 'Not found.' }));
  app.use(errorHandler);
  return { calls, get: (path, role = 'admin', method = 'GET') => request(app, '/admin' + path, undefined, {
    method, headers: role ? { authorization: role } : {},
  }) };
}

test('admin account reads require an admin account and enforce section roles', async () => {
  const { get, calls } = fixture();
  assert.equal((await get('/accounts?section=orders', '')).status, 401);
  for (const role of ['farmer', 'customer', 'device']) {
    assert.equal((await get('/accounts?section=orders', role)).status, 403);
  }
  assert.deepEqual((await get('/accounts?section=inventory')).body.accounts, [farmer]);
  assert.deepEqual((await get('/accounts?section=orders&role=farmer')).body.accounts, [farmer]);
  assert.deepEqual((await get('/accounts?section=orders&role=customer')).body.accounts, [buyer]);
  assert.equal((await get('/accounts?section=inventory&role=customer')).status, 400);
  assert.deepEqual((await get('/accounts?section=orders&search=BUYER')).body.accounts, [buyer]);
  assert.equal((await get('/accounts/' + buyer.uid + '/inventory')).status, 404);
  assert.equal((await get('/accounts/' + buyer.uid + '/orders', 'admin', 'POST')).status, 404);
  assert.deepEqual(calls, []);
});

test('orders use the selected seller or buyer and omit private fulfillment data', async () => {
  const { get, calls } = fixture();
  for (const subject of [farmer, buyer]) {
    const result = await get('/accounts/' + subject.uid + '/orders');
    assert.equal(result.status, 200);
    assert.equal(result.body.account.uid, subject.uid);
    assert.deepEqual(result.body.orders[0].items, [{ product_name: 'Basil', quantity: 2, unit: 'kg' }]);
    assert.equal(result.body.orders[0].shipping_address, undefined);
  }
  assert.deepEqual(calls, [farmer.uid, buyer.uid]);
});

test('admin device views omit device keys and reject a device outside the selected account', async () => {
  const { get } = fixture();
  const result = await get('/accounts/' + farmer.uid + '/devices');
  assert.deepEqual(result.body.devices, [{ deviceId: 'board-one', name: 'Board' }]);
  assert.equal((await get('/accounts/' + farmer.uid + '/dashboard?device=unpaired')).status, 404);
});

test('permanent deletion requires a human admin, matching email, and a non-admin target', async () => {
  const actions = [];
  const adminId = '33333333-3333-4333-8333-333333333333';
  const pool = {
    async connect() {
      return {
        release() {},
        async query(sql, parameters) {
          actions.push(sql);
          if (sql.includes('SELECT email, role')) {
            return { rows: parameters[0] === buyer.uid ? [buyer] : [] };
          }
          return { rows: [], rowCount: 0 };
        },
      };
    },
  };
  const app = express();
  app.use(createAdminAccountsRouter({ pool, authenticate(req, _res, next) {
    const token = req.get('Authorization');
    req.user = { uid: adminId, role: token === 'customer' ? token : 'admin', hygrowDevice: token === 'device' };
    next();
  } }));
  app.use(errorHandler);
  const remove = (uid, email, role = 'admin') => request(app, '/accounts/' + uid, { email }, {
    method: 'DELETE', headers: { authorization: role },
  });
  assert.equal((await remove(buyer.uid, buyer.email, 'customer')).status, 403);
  assert.equal((await remove(buyer.uid, buyer.email, 'device')).status, 403);
  assert.equal((await remove(adminId, buyer.email)).status, 404);
  assert.equal(actions.length, 0);
  assert.equal((await remove(buyer.uid, farmer.email)).status, 400);
  assert.equal(actions.at(-1), 'ROLLBACK');
  assert.equal((await remove(buyer.uid, buyer.email)).status, 204);
  assert.ok(actions.includes('DELETE FROM hygrow_accounts WHERE uid = $1'));
  assert.equal(actions.at(-1), 'COMMIT');
});
