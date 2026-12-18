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
    const online = createPostgresMarketplace(pool, {
      async create(id, amount) {
        assert.equal(amount, 7000);
        return { id: 'plink_' + id, short_url: 'https://rzp.io/i/fixture' };
      },
      keyId: 'rzp_test_fixture',
      async createOrder(_id, amount) {
        assert.equal(amount, 7000);
        return { id: 'order_fixture' };
      },
      verifyOrderSignature(orderId, body) {
        assert.equal(orderId, 'order_fixture');
        assert.equal(body.razorpay_signature, 'fixture');
        return 'pay_fixture';
      },
      async inspect() { return paymentStatus; },
    });
    const orderBody = {
      listing_id: one.listing_id, quantity: 2, expected_unit_price: 35, idempotency_key: randomUUID(),
      shipping_address:'Test street', shipping_city:'City', shipping_state:'State', shipping_pincode:'12345',
    };
    const pending = await online.createPayment(customer, orderBody, actorId);
    assert.equal(pending.status, 'pending');
    assert.equal((await online.pendingPayment(customer)).id, pending.id);
    assert.equal((await online.createPayment(customer, orderBody, actorId)).id, pending.id);
    assert.equal((await market.listing(one.listing_id)).stock, 1);
    assert.equal((await market.orders(customer)).length, 1);
    await assert.rejects(online.checkPayment(otherCustomer, pending.id), { status: 404 });
    await assert.rejects(market.createOrder(customer, orderBody), { status: 409 });
    assert.equal((await online.checkPayment(customer, pending.id)).status, 'pending');
    paymentStatus = { status: 'expired' };
    assert.equal((await online.checkPayment(customer, pending.id)).status, 'expired');
    assert.equal((await market.listing(one.listing_id)).stock, 3);
    paymentStatus = { status: 'pending' };
    const replacement = await online.createPayment(customer, orderBody, actorId, true);
    assert.equal(replacement.order_id, 'order_fixture');
    assert.equal(replacement.currency, 'INR');
    await assert.rejects(online.verifyPayment(otherCustomer, replacement.id, {}), { status: 404 });
    const proof = { razorpay_signature: 'fixture' };
    assert.equal((await online.verifyPayment(customer, replacement.id, proof)).status, 'pending');
    paymentStatus = { status: 'paid', paymentId: 'pay_fixture' };
    const confirmations = await Promise.all([1, 2].map(() => online.verifyPayment(customer, replacement.id, proof)));
    assert.deepEqual(confirmations[0].orderIds, confirmations[1].orderIds);
    const [paidId] = confirmations[0].orderIds;
    assert.equal((await market.order(customer, paidId)).payment_method, 'Razorpay');
    assert.equal((await market.listing(one.listing_id)).stock, 1);
    assert.equal((await market.orders(customer)).length, 2);
    await assert.rejects(market.updateOrderStatus(customer, paidId, { status: 'cancelled' }), { status: 409 });
    const seller = produce.find(listing => listing.id === one.listing_id).farmer_id === farmer.uid ? farmer : otherFarmer;
    for (const status of ['confirmed', 'processing', 'out_for_delivery', 'delivered']) {
      await market.updateOrderStatus(seller, paidId, { status });
    }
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
