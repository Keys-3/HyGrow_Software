import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { createRazorpayCheckout } from '../services/razorpayCheckout.js';

const checkout = { id: 'checkout-fixture', gateway_id: 'plink_fixture', amount_paise: 2500 };
const link = { id: checkout.gateway_id, reference_id: checkout.id, amount: 2500, amount_paid: 2500,
  currency: 'INR', status: 'paid', order_id: 'order_fixture', payments: [{ payment_id: 'pay_fixture', amount: 2500 }] };
const payment = { id: 'pay_fixture', order_id: 'order_fixture', amount: 2500, currency: 'INR', status: 'captured', amount_refunded: 0 };

test('Standard Checkout creates a quoted Razorpay order and verifies its server-stored ID', async () => {
  let sent;
  const gateway = createRazorpayCheckout({ key: 'fixture', secret: 'fixture-secret',
    sdk: { orders: { async create(body) { sent = body; return { id: payment.order_id, ...body }; } } },
    fetchImpl: async () => Response.json(payment),
  });
  const order = await gateway.createOrder(checkout.id, checkout.amount_paise);
  assert.deepEqual(sent, { amount: 2500, currency: 'INR', receipt: checkout.id, partial_payment: false });
  const proof = { razorpay_order_id: order.id, razorpay_payment_id: payment.id,
    razorpay_signature: createHmac('sha256', 'fixture-secret').update(order.id + '|' + payment.id).digest('hex') };
  assert.equal(gateway.verifyOrderSignature(order.id, proof), payment.id);
  for (const invalid of [{}, { ...proof, razorpay_order_id: 'order_other' }, { ...proof, razorpay_signature: '0'.repeat(64) }]) {
    assert.throws(() => gateway.verifyOrderSignature(order.id, invalid), { status: 400 });
  }
  assert.deepEqual(await gateway.inspect({ ...checkout, gateway_id: order.id }, payment.id), { status: 'paid', paymentId: payment.id });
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
