import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { isInventoryMarketListing } from '../src/utils/marketListings.ts';
const source = fs.readFileSync(new URL('../src/hooks/useInventory.ts', import.meta.url), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
function harness({ coolify = false, api = async () => { throw new Error('Unexpected Marketplace API call'); } } = {}) {
  const values = [], writes = []; let index = 0, listener, docs = [], missingInventory = false;
  const farmer = { id: 'farmer', role: 'farmer', name: 'Farm' };
  let activeUser = farmer.id;
  const snapshot = () => ({ docs: docs.map((data, index) => ({ id: 'listing-' + index, ref: 'market_listings/listing-' + index, data: () => data })) });
  const canonical = { id: 'stock', farmer_id: 'farmer', name: 'Real harvest', description: '', category: 'Herbs', price_per_unit: 30, quantity: 5, unit: 'kg' };
  const modules = {
    react: { useState: (initial) => { const i = index++; values[i] = initial; return [initial, (value) => { values[i] = value; }]; }, useCallback: (fn) => fn, useRef: initial => ({ current: initial }) },
    'firebase/auth': { onAuthStateChanged: () => () => {} },
    'firebase/firestore': { Timestamp: class {}, collection: (_, path) => path, query: (...args) => args, where: (...args) => args, orderBy: (...args) => args,
      doc: (...args) => args.filter((value) => typeof value === 'string').join('/') || 'market_listings/new', serverTimestamp: () => 'SERVER',
      onSnapshot: (_, success, error) => { listener = { success, error }; return () => {}; }, getDocs: async () => snapshot(),
      getDoc: async () => ({ exists: () => !missingInventory, id: 'stock', data: () => canonical }),
      writeBatch: () => { const changes = []; return { set: (...args) => changes.push(['set', ...args]), update: (...args) => changes.push(['update', ...args]), delete: (...args) => changes.push(['delete', ...args]), commit: async () => writes.push(changes) }; } },
    '../../firebase': { db: {}, auth: { currentUser: { uid: 'farmer' } } },
    '../store/useAppStore': { __esModule: true, default: (selector) => selector({ user: farmer, isAuthenticated: true }) },
    '../services/coolifyAccount': { usesCoolifyAccounts: coolify, getCoolifySessionUid: () => activeUser },
    '../services/coolifyMarketplace': { requestCoolifyMarketplace: api },
    '../utils/marketListings': { isInventoryMarketListing },
    '../utils/produceImages': { getPublicProducePhotoUrl: value => value?.startsWith('https://') ? value : null },
  };
  const module = { exports: {} }; vm.runInNewContext(code, { module, exports: module.exports, require: (name) => { if (!modules[name]) throw new Error(name); return modules[name]; }, console, AbortController });
  const hook = module.exports.default();
  return { hook, values, writes, records: (records) => { docs = records; }, emit: async () => listener.success(snapshot()), fail: () => listener.error(new Error('Unavailable')), missing: () => { missingInventory = true; }, setStock: value => { canonical.quantity = value; }, setPhoto: value => { canonical.image_url = value; }, switchAccount: uid => { activeUser = uid; } };
}
test('market stays empty without published inventory and excludes plant records', async () => {
  const h = harness(); h.hook.subscribeToMarketListings(); await h.emit(); assert.equal(h.values[1].length, 0);
  h.records([{ title: 'Methi', plantId: 'plant-methi', is_active: true, stock: 5 }, { title: 'Published Methi', inventory_id: 'stock', farmer_id: 'farmer', is_active: true, stock: 5 }, { inventory_id: 'stock', farmer_id: 'farmer', is_active: false }]);
  await h.emit(); assert.equal(h.values[1].length, 1); assert.equal(h.values[1][0].title, 'Published Methi');
  await h.hook.fetchMarketListings(); assert.equal(h.values[1].length, 1);
  h.fail(); assert.equal(h.values[1].length, 1); assert.equal(h.values[3], 'Unavailable');
});
test('publishing uses actual saved inventory and commits its listed flag with the listing', async () => {
  const h = harness(); await h.hook.listItemToMarket({ id: 'stock', name: 'Plant-log title' });
  assert.equal(h.writes.length, 1); assert.equal(h.writes[0].length, 2);
  assert.equal(h.writes[0][0][2].title, 'Real harvest'); assert.equal(h.writes[0][0][2].farmer_rating, 0); assert.equal(h.writes[0][1][2].is_listed, true);
  assert.equal(h.writes[0][0][2].image_url, null);
  await h.hook.unlistItemFromMarket('listing', 'stock'); assert.equal(h.writes[1].length, 2);
  h.missing(); await assert.rejects(h.hook.listItemToMarket({ id: 'plant-methi' }), /inventory item/);
});

test('publishing keeps a public seller photo and omits private photo references', async () => {
  const h = harness();
  const custom = 'https://grower.example/harvest.jpg';
  h.setPhoto(custom);
  assert.equal((await h.hook.listItemToMarket({ id: 'stock' })).image_url, custom);
  assert.equal(h.writes[0][0][2].image_url, custom);
  h.setPhoto('hygrow-photo:private/photo');
  assert.equal((await h.hook.listItemToMarket({ id: 'stock' })).image_url, null);
  assert.equal(h.writes[1][0][2].image_url, null);
});

test('deleting inventory deactivates its market listings in the same commit', async () => {
  const h = harness(); h.records([{ inventory_id: 'stock', farmer_id: 'farmer', is_active: true }]);
  await h.hook.deleteInventoryItem('stock');
  assert.equal(h.writes.length, 1);
  assert.equal(h.writes[0][0][2].is_active, false);
  assert.equal(h.writes[0][1][0], 'delete');
  assert.equal(h.writes[0][1][1], 'inventory/stock');
});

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

test('sold-out produce is hidden and cannot be published from Firebase inventory', async () => {
 const h = harness(); h.hook.subscribeToMarketListings();
 h.records([{ inventory_id: 'stock', farmer_id: 'farmer', is_active: true, stock: 0 }, { inventory_id: 'stock', farmer_id: 'farmer', is_active: true, stock: 3 }]);
 await h.emit(); assert.equal(h.values[1].length, 1); assert.equal(h.values[1][0].stock, 3);
 h.setStock(0); await assert.rejects(h.hook.listItemToMarket({id:'stock'}), /Add stock/); assert.equal(h.writes.length, 0);
});
test('inventory changes update linked marketplace stock and price in the same batch', async () => {
 const h = harness(); h.records([{ inventory_id:'stock', farmer_id:'farmer', is_active:true, stock:5 }, { inventory_id:'other', farmer_id:'farmer', is_active:true, stock:9 }]);
 await h.hook.updateInventoryItem('stock', { quantity:0, price_per_unit:42 });
 assert.equal(h.writes.length,1); assert.equal(h.writes[0].length,2);
 assert.equal(h.writes[0][0][1],'inventory/stock'); assert.equal(h.writes[0][0][2].quantity,0);
 assert.equal(h.writes[0][1][2].stock,0); assert.equal(h.writes[0][1][2].price,42);
});
