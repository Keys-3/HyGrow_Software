import assert from 'node:assert/strict';
import test from 'node:test';
import { cashDue, managementRecord, orderPaymentLabel, reviewRequest } from '../src/utils/adminManagement.js';

const payout = { verified: true, suspended: false, status: 'pending', revision: 3, hint: 'acc_••••0123' };
const linkedId = 'acc_ABCDEFGHIJ0123';
const order = { id: 'order-id', status: 'delivered', account: { role: 'farmer', name: 'Grower' }, title: 'Coriander',
  paymentMethod: 'COD', payoutStatus: 'manual', pricePaise: 1525, growerPaise: 1220, platformPaise: 305 };

test('an approval requires an independently entered linked ID for this pending grower', () => {
  for (const invalid of ['', 'acc_••••0123', 'acc_ABCDEFGHIJ9876', 'wrong']) {
    assert.equal(reviewRequest(payout, 'approved', invalid), null);
  }
  for (const invalid of [{ verified: false }, { suspended: true }, { status: 'approved' }, { status: 'rejected' }]) {
    assert.equal(reviewRequest({ ...payout, ...invalid }, 'approved', linkedId), null);
  }
  assert.deepEqual(reviewRequest(payout, 'approved', linkedId),
    { status: 'approved', account_id: linkedId, revision: 3 });
  assert.equal(reviewRequest(payout, 'rejected', '   '), null);
  assert.deepEqual(reviewRequest({ ...payout, status: 'approved' }, 'rejected', ' Please review contact email. '),
    { status: 'rejected', revision: 3, reason: 'Please review contact email.' });
});

test('only delivered, outstanding COD can be recorded, using the exact allocation from the server', () => {
  assert.equal(orderPaymentLabel(order), 'Cash due');
  assert.equal(managementRecord('orders', order).split, 'Grower ₹12.20 · HyGrow ₹3.05');
  assert.deepEqual(reviewRequest(order, 'cash', ''), { growerPaise: 1220, platformPaise: 305 });
  for (const invalid of [{ reconciledAt: '2026-01-01' }, { payoutStatus: null }, { status: 'cancelled' },
    { status: 'pending' }, { paymentMethod: 'Razorpay' }, { account: { role: 'customer' } }]) {
    assert.equal(cashDue({ ...order, ...invalid }), false);
  }
  assert.equal(managementRecord('overview', { ...order, status: 'cancelled' }).split, '');
  assert.equal(orderPaymentLabel({ ...order, paymentMethod: 'Razorpay', payoutStatus: 'failed' }), 'Transfer failed');
  assert.equal(orderPaymentLabel({ ...order, paymentMethod: 'Razorpay', payoutStatus: 'pending' }), 'Transfer pending');
  assert.equal(orderPaymentLabel({ ...order, paymentMethod: 'Razorpay', payoutStatus: 'processed' }), 'Transfer processed');
});
