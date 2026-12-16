import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { isInventoryMarketListing } from '../src/utils/marketListings.ts';
const source = fs.readFileSync(new URL('../src/hooks/useInventory.ts', import.meta.url), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
function harness({ coolify = false, workspace = null, itemId, api = async () => { throw new Error('Unexpected Marketplace API call'); } } = {}) {
  const values = [], writes = []; let index = 0, listener, docs = [], missingInventory = false;
  const farmer = { id: 'farmer', role: 'farmer', name: 'Farm' };
  let activeUser = workspace?.actorId ?? farmer.id;
  const snapshot = () => ({ docs: docs.map((data, index) => ({ id: 'listing-' + index, ref: 'market_listings/listing-' + index, data: () => data })) });
  const canonical = { id: 'stock', farmer_id: 'farmer', name: 'Real harvest', description: '', category: 'Herbs', price_per_unit: 30, quantity: 5, unit: 'kg' };
  let tick, resume;
  const appState = { currentState:'active', addEventListener: (_, handler) => {
    resume = handler;
    return { remove: () => { resume = undefined; } };
  } };
  const modules = {
    'react-native': { AppState:appState },
    react: { useState: (initial) => { const i = index++; values[i] = initial; return [initial, (value) => { values[i] = value; }]; }, useCallback: (fn) => fn, useRef: initial => ({ current: initial }) },
    'firebase/auth': { onAuthStateChanged: () => () => {} },
    'firebase/firestore': { Timestamp: class {}, collection: (_, path) => path, query: (...args) => args, where: (...args) => args, orderBy: (...args) => args,
      doc: (...args) => args.filter((value) => typeof value === 'string').join('/') || 'market_listings/new', serverTimestamp: () => 'SERVER',
      onSnapshot: (_, success, error) => { listener = { success, error }; return () => {}; }, getDocs: async () => snapshot(),
      getDoc: async () => ({ exists: () => !missingInventory, id: 'stock', data: () => canonical }),
      writeBatch: () => { const changes = []; return { set: (...args) => changes.push(['set', ...args]), update: (...args) => changes.push(['update', ...args]), delete: (...args) => changes.push(['delete', ...args]), commit: async () => writes.push(changes) }; } },
    '../../firebase': { db: {}, auth: { currentUser: { uid: 'farmer' } } },
    '../components/AccountWorkspace': { useAccountWorkspace: () => workspace },
    '../store/useAppStore': { __esModule: true, default: (selector) => selector({ user: farmer, isAuthenticated: true }) },
    '../services/coolifyAccount': { usesCoolifyAccounts: coolify, getCoolifySessionUid: () => activeUser },
    '../services/coolifyMarketplace': { requestCoolifyMarketplace: api },
    '../utils/marketListings': { isInventoryMarketListing },
    '../utils/produceImages': { getPublicProducePhotoUrl: value => value?.startsWith('https://') ? value : null },
  };
  const module = { exports: {} }; vm.runInNewContext(code, { module, exports: module.exports, require: (name) => { if (!modules[name]) throw new Error(name); return modules[name]; }, console, AbortController,
    setInterval(fn, delay) { assert.equal(delay, 60000); tick = fn; return 1; },
    clearInterval() { tick = undefined; },
  });
  const hook = module.exports.default(itemId);
  return { hook, tick: () => tick?.(), change: state => { appState.currentState = state; resume?.(state); }, values, writes, records: (records) => { docs = records; }, emit: async () => listener.success(snapshot()), fail: () => listener.error(new Error('Unavailable')), missing: () => { missingInventory = true; }, setStock: value => { canonical.quantity = value; }, setPhoto: value => { canonical.image_url = value; }, switchAccount: uid => { activeUser = uid; } };
}







test('Coolify lists produce publicly and manages inventory with only authenticated requests', async () => {
  const requests = [];
  const item = { id: 'crop-id', name: 'Lettuce', category: 'Vegetables', quantity: 0, unit: 'kg', price_per_unit: 9.5, image_url: null };
  const listing = { id: 'listing-id', title: 'Lettuce', stock: 25, image_url: null };
  const h = harness({ coolify: true, api: async (path, options) => {
    requests.push({ path, ...options });
    return { inventory: [item], listings: [listing], item, listing };
  } });
  await h.hook.refreshInventory();
  const unsubscribe = h.hook.subscribeToMarketListings();
  await new Promise(resolve => setImmediate(resolve));
  unsubscribe();
  await h.hook.fetchMarketListings();
  assert.deepEqual(h.values[0], [item]);
  assert.deepEqual(h.values[1], [listing]);
  assert.equal(await h.hook.addInventoryItem(item), item);
  await h.hook.updateInventoryItem(item.id, { quantity: 25 });
  assert.equal(await h.hook.listItemToMarket(item), listing);
  await h.hook.unlistInventoryItem(item.id);
  await h.hook.deleteInventoryItem(item.id);
  assert.deepEqual(requests.map(({ path, method, authenticated }) => [path, method || 'GET', Boolean(authenticated)]), [
    ['/inventory', 'GET', true], ['/listings', 'GET', false], ['/listings', 'GET', false],
    ['/inventory', 'POST', true], ['/inventory/crop-id', 'PATCH', true],
    ['/inventory/crop-id/listing', 'POST', true], ['/inventory/crop-id/listing', 'DELETE', true],
    ['/inventory/crop-id', 'DELETE', true],
  ]);
  h.switchAccount('different-farmer');
  await assert.rejects(h.hook.deleteInventoryItem(item.id), /session changed/);
  assert.equal(requests.length, 8);
  assert.deepEqual(h.writes, []);
});

test('inventory requests use the selected farmer while retaining the admin session', async () => {
  const requests = [];
  const workspace = { actorId: 'admin', account: { id: 'selected-farmer', role: 'farmer' } };
  const h = harness({ workspace, itemId: 'item', api: async (path, options) => {
    requests.push({ path, ...options });
    return { inventory: [], item: { id: 'item' } };
  } });
  await h.hook.refreshInventory();
  await h.hook.updateInventoryItem('item', { quantity: 7 });
  assert.equal(requests[0].path, '/inventory/item');
  assert.deepEqual(requests.map(({ accountId, authenticated }) => [accountId, authenticated]),
    [['selected-farmer', true], ['selected-farmer', true]]);
  h.switchAccount('other-session');
  await assert.rejects(h.hook.updateInventoryItem('item', { quantity: 8 }), /session changed/);
  assert.equal(requests.length, 2);
});

test('shop refreshes quietly while active, on foreground and stops on blur', async () => {
  let requests = 0;
  const app = harness({ api: async () => ({ listings:[{ id:'sample', stock:++requests }] }) });
  const done = () => new Promise(resolve => setImmediate(resolve));
  const stop = app.hook.subscribeToMarketListings();
  await done();
  app.tick();
  assert.equal(app.values[2], false);
  await done();
  assert.equal(app.values[1][0].stock, 2);
  app.change('background');
  app.tick();
  assert.equal(requests, 2);
  app.change('active');
  await done();
  assert.equal(requests, 3);
  stop();
  app.tick();
  app.change('active');
  assert.equal(requests, 3);
});
