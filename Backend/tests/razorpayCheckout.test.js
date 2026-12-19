import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { createRazorpayCheckout } from '../services/razorpayCheckout.js';
import { allocateShares } from '../services/marketPayments.js';

const checkout = { id: 'checkout-fixture', gateway_id: 'plink_fixture', amount_paise: 2500 };
const link = { id: checkout.gateway_id, reference_id: checkout.id, amount: 2500, amount_paid: 2500,
  currency: 'INR', status: 'paid', order_id: 'order_fixture', payments: [{ payment_id: 'pay_fixture', amount: 2500 }] };
const payment = { id: 'pay_fixture', order_id: 'order_fixture', amount: 2500, currency: 'INR', status: 'captured', amount_refunded: 0 };
const payout = { account: 'acc_AAAAAAAAAAAAAA', amount: 2000, currency: 'INR' };
const transfer = { id: 'trf_1', source: payment.order_id, recipient: payout.account, status: 'created', amount: 2000, currency: 'INR' };
const configured = { key: 'fixture', secret: 'fixture-secret', webhookSecret: 'webhook-fixture', routeEnabled: true };

test('Standard Checkout creates a quoted Razorpay order and verifies its server-stored ID', async () => {
  let sent;
  const gateway = createRazorpayCheckout({ ...configured,
    sdk: { orders: { async create(body) { sent = body; return { id: payment.order_id, ...body, transfers: [transfer] }; } } },
    fetchImpl: async () => Response.json(payment),
  });
  const order = await gateway.createOrder(checkout.id, checkout.amount_paise, [payout]);
  assert.deepEqual(sent, { amount: 2500, currency: 'INR', receipt: checkout.id, partial_payment: false, transfers: [payout] });
  const proof = { razorpay_order_id: order.id, razorpay_payment_id: payment.id,
    razorpay_signature: createHmac('sha256', 'fixture-secret').update(order.id + '|' + payment.id).digest('hex') };
  assert.equal(gateway.verifyOrderSignature(order.id, proof), payment.id);
  for (const invalid of [{}, { ...proof, razorpay_order_id: 'order_other' }, { ...proof, razorpay_signature: '0'.repeat(64) }]) {
    assert.throws(() => gateway.verifyOrderSignature(order.id, invalid), { status: 400 });
  }
  assert.deepEqual(await gateway.inspect({ ...checkout, gateway_id: order.id }, payment.id), { status: 'paid', paymentId: payment.id });
});

test('legacy keys never create orders or links and incomplete transfers cannot proceed to checkout', async () => {
  let calls = 0;
  let transfers;
  const sdk = { orders: { async create(body) {
    calls++;
    return { id: payment.order_id, ...body, transfers };
  } } };
  for (const overrides of [{ routeEnabled: undefined }, { webhookSecret: undefined }, { routeEnabled: 'true' }]) {
    const disabled = createRazorpayCheckout({ ...configured, sdk, ...overrides });
    assert.equal(disabled.routeEnabled, false);
    assert.equal(disabled.create, undefined);
    await assert.rejects(disabled.createOrder(checkout.id, 2500, [payout]), { status: 409 });
  }
  const gateway = createRazorpayCheckout({ ...configured, sdk });
  for (const invalid of [undefined, [], [{ ...payout, amount: 2001 }], [{ ...payout, account: 'bad' }], [payout, payout]]) {
    await assert.rejects(gateway.createOrder(checkout.id, 2500, invalid), { status: 409 });
  }
  assert.equal(calls, 0);
  for (transfers of [undefined, [], [{ ...transfer, recipient: 'acc_OTHER' }], [{ ...transfer, status: 'failed' }],
    [{ ...transfer, amount: 2001 }], [{ ...transfer, source: 'order_another' }]]) {
    await assert.rejects(gateway.createOrder(checkout.id, 2500, [payout]), { status: 502 });
  }
});

test('linked account verification is scoped to this merchant, active record and verified email', async () => {
  const account = { id: payout.account, type: 'route', status: 'created', email: 'grower@example.test' };
  let received = account;
  const gateway = createRazorpayCheckout({ ...configured, fetchImpl: async (url, params) => {
    assert.equal(url, 'https://api.razorpay.com/v2/accounts/' + payout.account);
    assert.equal(params.method, 'GET');
    return Response.json(received);
  } });
  await gateway.verifyLinkedAccount(payout.account, 'Grower@example.test');
  for (const change of [{ id: 'other' }, { type: 'standard' }, { email: 'other@example.test' }, { status: 'suspended' }]) {
    received = { ...account, ...change };
    await assert.rejects(gateway.verifyLinkedAccount(payout.account, account.email), { status: 409 });
  }
});

test('transfer webhooks require the original signature and the current amount from Route', async () => {
  const gateway = createRazorpayCheckout({ ...configured, fetchImpl: async () => Response.json({ ...transfer, status: 'processed' }) });
  const body = Buffer.from(JSON.stringify({ event: 'transfer.processed', payload: { transfer: { entity: transfer } } }));
  const signature = createHmac('sha256', configured.webhookSecret).update(body).digest('hex');
  assert.throws(() => gateway.webhookId(body, '0'.repeat(64)), { status: 401 });
  assert.equal(gateway.webhookId(body, signature), transfer.id);
  assert.equal(await gateway.transferStatus(transfer.id, transfer.amount), 'processed');
  await assert.rejects(gateway.transferStatus(transfer.id, 99), { status: 409 });
});

test('mixed-grower shares distribute odd paise deterministically, once per basket then per grower', () => {
  const lines = [151, 123, 118, 543, 199, 199, 199].map((price, i) => ({
    input: { quantity: 1 }, item: { farmer_id: 'f' + i % 3, listing_id: String(i), price_paise: price },
  }));
  const groups = allocateShares(lines);
  assert.equal(groups.length, 3);
  const expected = lines.map(row => row.growerPaise);
  assert.equal(expected.reduce((a, b) => a + b, 0), Math.round(1532 * 0.8));
  for (const group of groups) {
    assert.ok(Math.abs(group.gross * 0.8 - group.grower) < 1);
    assert.equal(group.grower, group.lines.reduce((sum, row) => sum + row.line.growerPaise, 0));
  }
  allocateShares([...lines].reverse());
  assert.deepEqual(lines.map(row => row.growerPaise), expected);
});

test('Razorpay checkout accepts only a captured, matching payment and verifies webhook bytes', async () => {
  let received = { ...payment };
  let returnLink = { ...link };
  const razorpay = createRazorpayCheckout({ key: 'fixture', secret: 'fixture', webhookSecret: 'webhook-fixture',
    fetchImpl: async url => Response.json(url.endsWith(checkout.gateway_id) ? returnLink : received) });
  assert.deepEqual(await razorpay.inspect(checkout), { status: 'paid', paymentId: payment.id });
  for (const changes of [{ status: 'authorized' }, { amount: 2499 }, { order_id: 'order_other' }, { amount_refunded: 1 }]) {
    received = { ...payment, ...changes };
    assert.deepEqual(await razorpay.inspect(checkout), { status: 'pending' });
  }
  returnLink = { ...link, amount: 1999 };
  await assert.rejects(razorpay.inspect(checkout), { status: 409 });
  const body = Buffer.from(JSON.stringify({ event: 'payment_link.paid', payload: { payment_link: { entity: { id: checkout.gateway_id } } } }));
  const signature = createHmac('sha256', 'webhook-fixture').update(body).digest('hex');
  assert.equal(razorpay.webhookId(body, signature), checkout.gateway_id);
  assert.throws(() => razorpay.webhookId(Buffer.concat([body, Buffer.from(' ')]), signature), { status: 401 });
});
