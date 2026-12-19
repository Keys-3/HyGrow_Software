import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function load(path, modules = {}) {
  const source = fs.readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    fileName: path, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  vm.runInNewContext(outputText, { exports, require: name => modules[name] ?? {} });
  return exports;
}

test('saved methods use only the signed-in marketplace account and preserve the other checkout methods', async () => {
  const requests = [];
  const api = load('services/paymentSettings.ts', {
    './coolifyMarketplace': { requestCoolifyMarketplace: (path, options) => requests.push({ path, ...options }) },
  });
  await api.paymentSettings();
  await api.paymentSettings({ method: 'upi' });
  await api.paymentSettings({ account_id: null });
  assert.deepEqual(JSON.parse(JSON.stringify(requests)), [
    { path: '/payment-settings', authenticated: true },
    { path: '/payment-settings', authenticated: true, method: 'PATCH', body: { method: 'upi' } },
    { path: '/payment-settings', authenticated: true, method: 'PATCH', body: { account_id: null } },
  ]);
  for (const method of ['card', 'upi', 'netbanking']) {
    const { display } = api.checkoutDisplay(method);
    assert.equal(display.blocks.preferred.instruments[0].method, method);
    assert.equal(display.preferences.show_default_blocks, true);
    assert.equal(display.sequence[0], 'block.preferred');
  }
  for (const method of ['cod', 'online', 'other', undefined]) assert.equal(api.checkoutDisplay(method), undefined);
});

test('online checkout needs a web customer, an enabled platform and approval on every listing', () => {
  const { canPayOnline } = load('services/paymentSettings.ts');
  const item = { online_payment: true };
  assert.ok(canPayOnline(true, false, true, [item, item]));
  for (const args of [[false, false, true, [item]], [true, true, true, [item]], [true, false, false, [item]],
    [true, false, true, [item, {}]], [true, false, true, [{ online_payment: false }]], [true, false, true, []]]) {
    assert.equal(canPayOnline(...args), false);
  }
});

test('email proof is required for all workspaces, phone proof only after explicit activation', () => {
  const { needsVerification } = load('components/VerificationRequired.tsx', {
    'react-native': { StyleSheet: { create: value => value } },
    '../theme/theme': { borderRadius: {}, spacing: {}, typography: {} },
  });
  assert.equal(needsVerification({}), true);
  assert.equal(needsVerification({ emailVerified: false, phoneVerified: true }), true);
  assert.equal(needsVerification({ emailVerified: true }), false);
  assert.equal(needsVerification({ emailVerified: true, phoneVerificationRequired: true }), true);
  assert.equal(needsVerification({ emailVerified: true, phoneVerificationRequired: true, phoneVerified: true }), false);
});
