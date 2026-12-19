import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { seedMarketPreviews } from '../scripts/seedMarketPreviews.js';
import { createPostgresMarketplaceRouter } from '../routes/postgresMarketplace.js';
import { postgresAccountsSchema } from '../services/postgresAccounts.js';
import { createPostgresMarketplace, postgresMarketplaceSchema } from '../services/postgresMarketplace.js';
import { errorHandler } from '../utils/errors.js';
import { permanentlyDeleteAccount } from '../services/adminAccountDeletion.js';
import { createPostgresDeviceStore } from '../services/postgresDeviceStore.js';

function httpFixture(t, marketplace, users) {
  const app = express();
  const authenticate = (req, res, next) => {
    const user = users?.get(req.get('Authorization'));
    if (!user) return res.status(401).json({ message: 'Authentication required.' });
    req.user = user;
    next();
  };
  app.use('/api/marketplace', createPostgresMarketplaceRouter({ marketplace, authenticate, browseLimits: [], writeLimits: [] }));
  app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  return async (path, { method = 'GET', body, token } = {}) => {
    if (!server.listening) await once(server, 'listening');
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/marketplace${path}`, {
      method,
      headers: { ...(body && { 'Content-Type': 'application/json' }), ...(token && { Authorization: token }) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, body: await response.json() };
  };
}

test('published listings are public while inventory and orders require sign-in', async t => {
  const request = httpFixture(t, { listings: async () => [] });
  assert.deepEqual(await request('/listings'), { status: 200, body: { listings: [], charges:{
    tax_added_paise:0, delivery_paise:0, handling_paise:0, minimum_order_paise:0,
  } } });
  assert.equal((await request('/inventory')).status, 401);
  assert.equal((await request('/orders')).status, 401);
  assert.equal((await request('/orders/cart', { method:'POST', body:{} })).status, 401);
});

test('public PIN search returns local areas and an editable town without account access', async t => {
  const request = httpFixture(t, {});
  const { status, body } = await request('/postal-codes/110092');
  assert.equal(status, 200);
  assert.equal(body.state, 'Delhi');
  assert.equal(body.city, 'Delhi');
  assert.ok(body.areas.includes('Laxmi Nagar') && body.areas.includes('Anand Vihar'));
  assert.equal(new Set(body.areas).size, body.areas.length);
  const bengaluru = (await request('/postal-codes/560001')).body;
  assert.equal(bengaluru.state, 'Karnataka');
  assert.equal(bengaluru.city, 'Bengaluru');
  for (const pin of ['11009', '1100920', 'abc123', '999999']) {
    assert.equal((await request('/postal-codes/' + pin)).status, 404);
  }
});

test('the store rejects device and Customer inventory writes and rejects injected fields', async () => {
  const marketplace = createPostgresMarketplace({ query: () => { throw new Error('Validation must precede SQL.'); } });
  const farmer = { uid: randomUUID(), role: 'farmer' };
  await assert.rejects(marketplace.createInventory({ ...farmer, hygrowDevice: true }, {}), { status: 403 });
  await assert.rejects(marketplace.createInventory({ ...farmer, role: 'customer' }, {}), { status: 403 });
  await assert.rejects(marketplace.createInventory(farmer, { farmer_id: randomUUID() }), { status: 400 });
  await assert.rejects(marketplace.updateInventory(farmer, randomUUID(), { image_url: 'https://alice:private@example.test/photo' }), { status: 400 });
  await assert.rejects(marketplace.createOrder(farmer, {}), { status: 403 });
  await assert.rejects(marketplace.updateOrderStatus(farmer, randomUUID(), { status: ['cancelled'] }), { status: 400 });
});

test('payment settings are owner-only, reject injected account and approval fields, and never expose payout IDs', async t => {
  const users = new Map(['admin', 'farmer', 'customer'].map(role => [role, { uid: randomUUID(), role }]));
  const accountId = 'acc_AAAAAAAAAA1234';
  const market = createPostgresMarketplace({ query: async (_sql, values) => {
    assert.equal(values[0], users.get('farmer').uid);
    return { rows: [{ account_id: accountId, status: 'pending' }] };
  } }, { keyId: 'legacy' });
  const request = httpFixture(t, market, users);
  assert.equal((await request('/payment-settings')).status, 401);
  assert.equal((await request('/payment-settings', { token: 'admin' })).status, 403);
  const response = await request('/payment-settings', { token: 'farmer', method: 'PATCH', body: { account_id: accountId } });
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { method: 'cod', online_available: false, payout: { status: 'pending', account_hint: 'acc_••••1234' } });
  for (const [token, body] of [['farmer', { account_id: accountId, status: 'approved' }],
    ['farmer', { method: 'upi' }], ['customer', { method: 'upi', uid: randomUUID() }],
    ['customer', { account_id: accountId }], ['customer', { method: 'card', cvv: '123' }]]) {
    assert.equal((await request('/payment-settings', { token, method: 'PATCH', body })).status, 400);
  }
  assert.equal((await request('/payments', { token: 'customer', method: 'POST', body: {} })).status, 409);
  assert.equal((await request('/payments/create-order', { token: 'customer', method: 'POST', body: {} })).status, 503);
  assert.equal((await request('/payments/current', { token: 'admin' })).status, 403);
});

test('cart checkout requires a customer and distinct priced items with separate retry keys', async () => {
  const market = createPostgresMarketplace({});
  const user = { uid:randomUUID(), role:'customer' };
  const item = { listing_id:randomUUID(), quantity:2, expected_unit_price:18, idempotency_key:randomUUID() };
  const delivery = { shipping_address:'Test street', shipping_city:'City', shipping_state:'State', shipping_pincode:'12345' };
  await assert.rejects(market.createCartOrders({ ...user, role:'farmer' }, {}), { status:403 });
  for (const items of [[], [null], [item, { ...item, listing_id: randomUUID() }],
    [item, { ...item, listing_id:item.listing_id.toUpperCase(), idempotency_key:randomUUID() }],
    [{ ...item, quantity:0 }], [{ ...item, seller_id:randomUUID() }], [{ ...item, shipping_city:'Other' }],
    [{ listing_id:item.listing_id, quantity:1, idempotency_key:item.idempotency_key }]]) {
    await assert.rejects(market.createCartOrders(user, { ...delivery, items }), { status:400 });
  }
});

test('PostgreSQL publishes Farmer-owned inventory and keeps stock and COD orders consistent', {
  skip: !process.env.HYGROW_TEST_POSTGRES_URL,
}, async () => {
  const { Pool } = await import('pg');
  const connectionString = process.env.HYGROW_TEST_POSTGRES_URL;
  const schema = `market_test_${randomUUID().replaceAll('-', '')}`;
  const admin = new Pool({ connectionString });
  const pool = new Pool({ connectionString, options: `-c search_path=${schema}` });
  let created = false;
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    created = true;
    await pool.query(postgresAccountsSchema);
    await pool.query(postgresMarketplaceSchema);
    await createPostgresDeviceStore(pool).initialize();
    const [farmer, otherFarmer, customer, otherCustomer] = ['farmer', 'farmer', 'customer', 'customer']
      .map(role => ({ uid: randomUUID(), role }));
    await Promise.all([farmer, otherFarmer, customer, otherCustomer].map((account, index) => pool.query(`
      INSERT INTO hygrow_accounts(uid,email,name,role,password_hash,created_at) VALUES($1,$2,$3,$4,$5,now())`,
    [account.uid, `fixture-${index}@example.test`, `Grower ${index}`, account.role, 'fixture-hash'])));
    const actorId = randomUUID();
    await pool.query(`INSERT INTO hygrow_accounts(uid,email,name,role,password_hash,created_at)
      VALUES($1,'admin@example.test','Fixture administrator','admin','fixture-hash',now())`, [actorId]);
    const market = createPostgresMarketplace(pool);
    assert.deepEqual(await market.listings(), []);
    const item = await market.createInventory(farmer, {
      name: 'Methi', category: 'Herbs', quantity: 3, unit: 'bundle', price_per_unit: 12.50,
    });
    assert.equal(item.is_listed, false);
    assert.deepEqual(await market.listings(), []);
    assert.deepEqual(await market.inventory(otherFarmer), []);
    assert.deepEqual(await market.inventory(farmer, item.id), [item]);
    await assert.rejects(market.inventory(otherFarmer, item.id), { status: 404 });
    await assert.rejects(market.updateInventory(otherFarmer, item.id, { quantity: 20 }), { status: 404 });
    await assert.rejects(market.publishListing(otherFarmer, item.id), { status: 404 });
    const listing = await market.publishListing(farmer, item.id);
    assert.equal(listing.farmer_name, 'Grower 0');
    assert.equal((await market.publishListing(farmer, item.id)).id, listing.id);
    assert.equal((await market.listing(listing.id)).price, 12.50);
    await market.updateInventory(farmer, item.id, { price_per_unit: 14.75 });
    assert.equal((await market.listing(listing.id)).price, 14.75);

    assert.equal((await market.listing(listing.id)).previous_price, undefined);
    await market.updateInventory(farmer, item.id, { price_per_unit: 11 });
    assert.equal((await market.listings())[0].previous_price, 14.75);
    await market.updateInventory(farmer, item.id, { quantity: 3, price_per_unit: 11 });
    assert.equal((await market.listing(listing.id)).previous_price, 14.75);
    await market.updateInventory(farmer, item.id, { name: item.name, category: item.category, unit: item.unit });
    assert.equal((await market.listing(listing.id)).previous_price, 14.75);
    await market.updateInventory(farmer, item.id, { unit: 'bag' });
    assert.equal((await market.listing(listing.id)).previous_price, undefined);
    await market.updateInventory(farmer, item.id, { price_per_unit: 14.75, unit: 'bundle' });
    const purchase = {
      listing_id: listing.id, quantity: 2, shipping_address: 'Example line', shipping_city: 'City',
      shipping_state: 'State', shipping_pincode: '12345', idempotency_key: randomUUID(),
    };
    await assert.rejects(market.createOrder(customer, { ...purchase, expected_unit_price: 12.50 }),
      { status: 409, message: /price changed/i });
    assert.equal((await market.listing(listing.id)).stock, 3);
    const quotedPurchase = { ...purchase, expected_unit_price: 14.75 };
    const [first, retry] = await Promise.all([market.createOrder(customer, quotedPurchase), market.createOrder(customer, quotedPurchase)]);
    assert.equal(first.id, retry.id);
    await assert.rejects(permanentlyDeleteAccount(pool, customer.uid, 'fixture-2@example.test', actorId), { status: 409 });
    assert.equal(first.total_amount, 29.50);
    assert.equal(first.payment_method, 'COD');
    assert.equal(first.grower_paise, 2360);
    assert.equal(first.platform_paise, 590);
    assert.equal(first.payout_status, 'manual');
    assert.equal((await market.listing(listing.id)).stock, 1);
    await market.updateInventory(farmer, item.id, { price_per_unit: 15.25 });
    assert.equal((await market.createOrder(customer, quotedPurchase)).total_amount, 29.50);
    await assert.rejects(market.createOrder(customer, { ...quotedPurchase, quantity: 1 }), { status: 409 });
    await assert.rejects(market.createOrder(otherCustomer, { ...purchase, idempotency_key: randomUUID() }), { status: 409 });
    await assert.rejects(market.order(otherFarmer, first.id), { status: 404 });
    await assert.rejects(market.order(otherCustomer, first.id), { status: 404 });
    await assert.rejects(market.updateOrderStatus(customer, first.id, { status: 'confirmed' }), { status: 403 });
    assert.deepEqual((await market.orders(farmer)).map(order => order.id), [first.id]);
    await market.updateOrderStatus(customer, first.id, { status: 'confirmed' }, actorId);
    await assert.rejects(market.updateOrderStatus(customer, first.id, { status: 'cancelled' }), { status: 403 });
    await Promise.all([1, 2].map(() => market.updateOrderStatus(farmer, first.id, { status: 'cancelled' })));
    assert.equal((await market.listing(listing.id)).stock, 3);
    assert.deepEqual((await market.order(customer, first.id)).tracking.map(event => event.status), ['pending', 'confirmed', 'cancelled']);
    await market.unpublishListing(farmer, item.id);
    await assert.rejects(market.listing(listing.id), { status: 404 });
    await market.publishListing(farmer, item.id);
    await market.archiveInventory(farmer, item.id);
    assert.deepEqual(await market.listings(), []);
    assert.deepEqual(await market.inventory(farmer), []);
    assert.equal((await market.order(customer, first.id)).items[0].product_name, 'Methi');
    assert.equal(await seedMarketPreviews(pool), 10);
    assert.equal(await seedMarketPreviews(pool), 0);
    const previews = await market.listings();
    assert.equal(previews.length, 10);
    assert.ok(previews.every(product => product.farmer_name === 'HyGrow Gardens'));
    assert.ok(previews.every(product => product.is_demo && !product.inventory_id && !product.farmer_id));
    assert.deepEqual(await market.listing(previews[0].id), previews[0]);
    await assert.rejects(market.createOrder(customer, { ...purchase, listing_id: previews[0].id,
      idempotency_key: randomUUID() }), { status: 404 });
    assert.deepEqual(await market.inventory(farmer), []);
    // Fail the second lock after the first line has been written. No partial checkout may survive.
    const produce = await Promise.all([farmer, otherFarmer].map(async (owner, index) => {
      const record = await market.createInventory(owner, { name:index ? 'Tomato' : 'Lettuce', category:'Vegetables', quantity:3, unit:'kg', price_per_unit:35 });
      return market.publishListing(owner, record.id);
    }));
    const basket = { shipping_address:'Test street', shipping_city:'City', shipping_state:'State', shipping_pincode:'12345',
      items:produce.map(p => ({ listing_id:p.id, quantity:2, expected_unit_price:p.price, idempotency_key:randomUUID() }))
        .sort((a,b) => a.listing_id.localeCompare(b.listing_id)) };
    const [one, two] = basket.items;
    await market.mergeCart(otherCustomer, { items: basket.items.map(item => ({ id: item.listing_id, quantity: item.quantity })) });
    assert.deepEqual((await market.cart(otherCustomer)).map(item => item.id), [one.listing_id, two.listing_id]);
    assert.deepEqual(await market.cart(customer), []);
    for (const change of [{ quantity:4 }, { expected_unit_price:34 }]) {
      await assert.rejects(market.createCartOrders(otherCustomer, { ...basket, items:[one, { ...two, ...change }] }), { status:409 });
      assert.equal((await market.listing(one.listing_id)).stock, 3);
      assert.deepEqual(await market.orders(otherCustomer), []);
    }
    await assert.rejects(market.createCartOrders(otherCustomer, { ...basket, items:[one, { ...two, listing_id:previews[0].id }] }), { status:404 });
    const [cart, repeated] = await Promise.all([market.createCartOrders(otherCustomer, basket),
      market.createCartOrders(otherCustomer, { ...basket, items:[two,one] })]);
    assert.equal(cart.length, 2);
    assert.deepEqual(cart.map(order => order.exempt_hsn).sort(), ['0702','0705']);
    assert.equal(cart.reduce((n,o) => n + o.total_amount, 0), 140);
    assert.ok(cart.every(o => o.charges.delivery_paise === 0 && o.charges.tax_added_paise === 0 && o.charges.handling_paise === 0));
    assert.deepEqual(cart.map(o => o.id), repeated.map(o => o.id));
    assert.deepEqual(await market.cart(otherCustomer), []);
    assert.equal((await market.listing(one.listing_id)).stock, 1);
    assert.equal((await market.listing(two.listing_id)).stock, 1);
    await assert.rejects(market.createCartOrders(otherCustomer, { ...basket, items:[one] }), { status:409 });
    for (const order of cart) await market.updateOrderStatus(otherCustomer, order.id, { status:'cancelled' });
    let paymentStatus = { status: 'pending' };
    let transferStatus = 'pending';
    let gatewayRequests = 0;
    const growerIds = ['acc_AAAAAAAAAA1234', 'acc_BBBBBBBBBB1234'];
    const online = createPostgresMarketplace(pool, {
      routeEnabled: true,
      async verifyLinkedAccount(id, email) {
        assert.equal(email, 'fixture-' + growerIds.indexOf(id) + '@example.test');
      },
      keyId: 'rzp_test_fixture',
      async createOrder(_id, amount, transfers) {
        const id = 'order_fixture' + ++gatewayRequests;
        assert.equal(transfers.length, amount / 7000);
        assert.ok(transfers.every(t => t.amount === 5600 && t.currency === 'INR'));
        if (transfers.length === 2) assert.deepEqual(transfers.map(t => t.account).sort(), growerIds);
        return { id, transfers: transfers.map((row, index) => ({ id: 'trf_' + index, recipient: row.account })) };
      },
      verifyOrderSignature(orderId, body) {
        assert.equal(orderId, 'order_fixture2');
        assert.equal(body.razorpay_signature, 'fixture');
        return 'pay_fixture';
      },
      async inspect() { return paymentStatus; },
      async transferStatus(_id, amount) { assert.equal(amount, 5600); return transferStatus; },
      webhookId(id) { return id; },
    });
    const orderBody = {
      listing_id: one.listing_id, quantity: 2, expected_unit_price: 35, idempotency_key: randomUUID(),
      shipping_address:'Test street', shipping_city:'City', shipping_state:'State', shipping_pincode:'12345',
    };
    const reviewer = { uid: actorId, role: 'admin' };
    assert.equal((await online.savePaymentSettings(customer, { method: 'upi' })).method, 'upi');
    assert.equal((await online.paymentSettings(otherCustomer)).method, 'cod');
    assert.equal((await online.listing(one.listing_id)).online_payment, false);
    await assert.rejects(online.createPayment(customer, basket), { status: 409 });
    assert.equal((await market.listing(two.listing_id)).stock, 3);
    for (const [index, owner] of [farmer, otherFarmer].entries()) {
      const account_id = growerIds[index];
      const approve = { status: 'approved', account_id, revision: 1 };
      await online.savePaymentSettings(owner, { account_id });
      await assert.rejects(online.reviewPayout(owner, owner.uid, approve), { status: 403 });
      await assert.rejects(online.reviewPayout(reviewer, owner.uid, approve), { status: 409 });
      await pool.query('UPDATE hygrow_accounts SET email_verified_at = now() WHERE uid = $1', [owner.uid]);
      await assert.rejects(online.reviewPayout(reviewer, owner.uid, { ...approve, account_id: growerIds[1 - index] }), { status: 409 });
      await online.reviewPayout(reviewer, owner.uid, approve);
      await assert.rejects(online.reviewPayout(reviewer, owner.uid, approve), { status: 409 });
      if (!index) await assert.rejects(online.createPayment(customer, basket), { status: 409 });
    }
    assert.equal(gatewayRequests, 0);
    assert.equal((await online.listing(one.listing_id)).online_payment, true);
    const pending = await online.createPayment(customer, orderBody);
    assert.equal(pending.status, 'pending');
    assert.equal((await online.pendingPayment(customer)).id, pending.id);
    assert.equal((await online.createPayment(customer, orderBody)).id, pending.id);
    assert.equal(gatewayRequests, 1);
    const disabled = createPostgresMarketplace(pool, { keyId: 'rzp_test_fixture', routeEnabled: false });
    assert.equal((await disabled.pendingPayment(customer)).order_id, undefined);
    // A checkout created before the split migration can be reconciled but never reopened.
    await pool.query('UPDATE hygrow_market_payment_checkouts SET route_key_id = NULL WHERE id = $1', [pending.id]);
    assert.equal((await online.pendingPayment(customer)).order_id, undefined);
    await pool.query("UPDATE hygrow_market_payment_checkouts SET gateway_id='plink_old', url='https://rzp.io/i/old' WHERE id = $1", [pending.id]);
    assert.equal((await online.pendingPayment(customer)).url, undefined);
    assert.equal((await market.listing(one.listing_id)).stock, 1);
    assert.equal((await market.orders(customer)).length, 1);
    await assert.rejects(online.checkPayment(otherCustomer, pending.id), { status: 404 });
    await assert.rejects(market.createOrder(customer, orderBody), { status: 409 });
    assert.equal((await online.checkPayment(customer, pending.id)).status, 'pending');
    paymentStatus = { status: 'expired' };
    assert.equal((await online.checkPayment(customer, pending.id)).status, 'expired');
    assert.equal((await market.listing(one.listing_id)).stock, 3);
    paymentStatus = { status: 'pending' };
    const replacement = await online.createPayment(customer, basket);
    assert.equal(replacement.order_id, 'order_fixture2');
    assert.equal(replacement.currency, 'INR');
    await pool.query("UPDATE hygrow_accounts SET email='other@example.test' WHERE uid=$1", [farmer.uid]);
    assert.equal((await online.pendingPayment(customer)).order_id, undefined);
    assert.equal((await online.listing(produce[0].id)).online_payment, false);
    await online.savePaymentSettings(otherFarmer, { account_id: null });
    assert.equal((await online.paymentSettings(otherFarmer)).payout.status, 'none');
    await pool.query("UPDATE hygrow_accounts SET email='fixture-0@example.test' WHERE uid=$1", [farmer.uid]);
    assert.equal((await online.paymentSettings(farmer)).payout.status, 'rejected');
    assert.equal((await online.listing(produce[0].id)).online_payment, false);
    assert.equal((await online.pendingPayment(customer)).order_id, undefined);
    await assert.rejects(online.verifyPayment(otherCustomer, replacement.id, {}), { status: 404 });
    const proof = { razorpay_signature: 'fixture' };
    assert.equal((await online.verifyPayment(customer, replacement.id, proof)).status, 'pending');
    paymentStatus = { status: 'paid', paymentId: 'pay_fixture' };
    const confirmations = await Promise.all([1, 2].map(() => online.verifyPayment(customer, replacement.id, proof)));
    assert.deepEqual(confirmations[0].orderIds, confirmations[1].orderIds);
    const [paidId] = confirmations[0].orderIds;
    assert.equal((await market.order(customer, paidId)).payment_method, 'Razorpay');
    assert.equal((await market.order(customer, paidId)).payout_status, 'pending');
    assert.equal((await market.order(customer, paidId)).grower_paise, 5600);
    assert.equal((await market.order(customer, paidId)).platform_paise, 1400);
    assert.equal((await market.listing(one.listing_id)).stock, 1);
    assert.equal((await market.orders(customer)).length, 3);
    await assert.rejects(market.updateOrderStatus(customer, paidId, { status: 'cancelled' }), { status: 409 });
    for (const id of confirmations[0].orderIds) {
      const seller = (await market.order(customer, id)).seller_id === farmer.uid ? farmer : otherFarmer;
      for (const status of ['confirmed', 'processing', 'out_for_delivery', 'delivered']) {
        await market.updateOrderStatus(seller, id, { status });
      }
    }
    transferStatus = 'failed';
    await online.paymentWebhook('trf_0');
    assert.equal((await market.order(customer, paidId)).payout_status, 'failed');
    await assert.rejects(permanentlyDeleteAccount(pool, customer.uid, 'fixture-2@example.test', actorId), { status: 409 });
    transferStatus = 'processed';
    await assert.rejects(online.refreshTransfer(customer, paidId), { status: 403 });
    await online.refreshTransfer(reviewer, paidId);
    await online.reconcileExpiredPayments();
    assert.equal((await market.order(customer, paidId)).payout_status, 'processed');
    const cash = await market.createOrder(otherCustomer, { ...orderBody, quantity: 1, listing_id: produce[0].id });
    for (const status of ['confirmed', 'processing', 'out_for_delivery', 'delivered']) await market.updateOrderStatus(farmer, cash.id, { status });
    await assert.rejects(permanentlyDeleteAccount(pool, farmer.uid, 'fixture-0@example.test', actorId), { status: 409 });
    await pool.query('UPDATE hygrow_market_orders SET reconciled_at=now(), reconciled_by=$1 WHERE id=$2', [actorId, cash.id]);
    await permanentlyDeleteAccount(pool, customer.uid, 'fixture-2@example.test', actorId);
    const retained = await market.order(farmer, first.id);
    assert.equal(retained.customer_id, null);
    assert.equal(retained.shipping_address, '');
    assert.equal(retained.items[0].product_name, 'Methi');
    assert.equal((await pool.query('SELECT uid FROM hygrow_accounts WHERE uid = $1', [customer.uid])).rowCount, 0);
    await permanentlyDeleteAccount(pool, farmer.uid, 'fixture-0@example.test', actorId);
    assert.equal((await pool.query('SELECT id FROM hygrow_market_orders WHERE id = $1', [first.id])).rowCount, 0);
  } finally {
    await pool.end();
    try {
      if (created) await admin.query(`DROP SCHEMA ${schema} CASCADE`);
    } finally {
      await admin.end();
    }
  }
});

test('publishing rejects sold-out inventory and public queries exclude zero stock', async () => {
 const farmer = { uid: randomUUID(), role: 'farmer' };
 const calls = [];
 const marketplace = createPostgresMarketplace({ query: async (sql, args) => { calls.push({sql,args}); return { rows: sql.startsWith('SELECT quantity') ? [{quantity:0}] : [] }; } });
 await assert.rejects(marketplace.publishListing(farmer,randomUUID()), {status:409});
 assert.equal(calls.length,1); assert.equal(calls[0].args[1],farmer.uid);
 await marketplace.listings(); assert.match(calls[1].sql,/item.quantity > 0/);
});

test('public prices expose only genuine recent reductions and orders still require authentication', async t => {
  const row = { price_paise:3000, previous_price_paise:5000, price_dropped_at:new Date() };
  const store = createPostgresMarketplace({ query: async () => ({ rows:[row] }) });
  const request = httpFixture(t, store);
  assert.equal((await request('/orders', { method:'POST', body:{} })).status, 401);
  assert.equal((await store.listings())[0].previous_price, 50);
  row.price_dropped_at = new Date(Date.now() - 8 * 86400000);
  assert.equal((await store.listings())[0].previous_price, undefined);
  row.price_dropped_at = new Date();
  row.price_paise = 5100;
  assert.equal((await store.listings())[0].previous_price, undefined);
});

test('preview seed is explicit, repeatable and separate from orderable inventory', async () => {
  const fake = { query: async (sql, [data]) => {
    assert.match(sql, /INSERT INTO hygrow_market_previews/);
    assert.doesNotMatch(sql, /hygrow_market_inventory|hygrow_accounts|hygrow_market_orders/);
    assert.match(sql, /ON CONFLICT .name. DO NOTHING/);
    const items = JSON.parse(data);
    assert.equal(new Set(items.map(([name]) => name)).size, 10);
    return { rowCount: items.length };
  } };
  assert.equal(await seedMarketPreviews(fake), 10);
});

test('only classified fresh produce carries the exempt HSN on public listings', async () => {
  const base = { category:'Vegetables', unit:'kg', price_paise:3000 };
  const rows = ['Tomato','Lettuce','Tomato sauce','Lettuce seedlings','Basil'].map(name => ({ ...base, name }));
  rows.push({ ...rows[0], description:'Preserved in oil' }, { ...rows[1], category:'Plants' });
  const market = createPostgresMarketplace({ query:async () => ({ rows }) });
  assert.deepEqual((await market.listings()).map(p => p.exempt_hsn), ['0702','0705',null,null,null,null,null]);
});
