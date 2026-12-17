import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const source = await readFile(new URL('../src/hooks/useCoolifyOrders.ts', import.meta.url), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const actions = {};
vm.runInNewContext(code, { exports: actions, require: () => ({}) });
const { coolifyOrderActions } = actions;
const farmer = { id: 'seller', role: 'farmer' };
const customer = { id: 'buyer', role: 'customer' };
const order = { seller_id: farmer.id, customer_id: customer.id };

test('a Farmer can advance only their own order and cancel only before dispatch', () => {
  const nextStatuses = { pending: 'confirmed', confirmed: 'processing', processing: 'out_for_delivery', out_for_delivery: 'delivered' };
  for (const [status, next] of Object.entries(nextStatuses)) {
    const result = coolifyOrderActions({ ...order, status }, farmer);
    assert.equal(result.nextStatus, next);
    assert.equal(result.canCancel, status !== 'out_for_delivery');
  }
  for (const status of ['delivered', 'cancelled']) {
    const result = coolifyOrderActions({ ...order, status }, farmer);
    assert.equal(result.nextStatus, undefined);
    assert.equal(result.canCancel, false);
  }
  assert.equal(coolifyOrderActions({ ...order, status: 'pending' }, { ...farmer, id: 'another' }).canCancel, false);
});

test('only the Customer who owns a pending order may cancel it', () => {
  for (const status of ['pending', 'confirmed', 'processing', 'out_for_delivery', 'delivered', 'cancelled']) {
    const result = coolifyOrderActions({ ...order, status }, customer);
    assert.equal(result.nextStatus, undefined);
    assert.equal(result.canCancel, status === 'pending');
  }
  assert.equal(coolifyOrderActions({ ...order, status: 'pending' }, { ...customer, id: 'another' }).canCancel, false);
});

test('an admin can advance an order inside the selected customer workspace', () => {
  const currentOrder = { ...order, status: 'confirmed' };
  assert.equal(coolifyOrderActions(currentOrder, customer, true).nextStatus, 'processing');
  assert.equal(coolifyOrderActions(currentOrder, { ...customer, id: 'other' }, true).nextStatus, undefined);
});
