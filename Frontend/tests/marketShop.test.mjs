import test from 'node:test';
import assert from 'node:assert/strict';
import { checkoutAmounts, cartSummary, defaultSearch, deliveryLocation, marketLayout, matchesOrderStatus, packSize, mergeLines, priorPrice, relatedProduce, restoreLines, searchProducts } from '../src/utils/marketShop.ts';

const items = [
  { id:'a', title:'Sweet basil', farmer_name:'River Farm', farmer_id:'river', category:'Herbs', price:70, previous_price:100, deal_until:'2026-12-08T00:00:00Z', stock:3 },
  { id:'b', title:'Spinach', farmer_name:'Test Farm', category:'Vegetables', price:45, stock:2 },
  { id:'c', title:'Basil', farmer_name:'Local Grower', category:'Herbs', price:100, stock:1 },
  { id:'d', title:'Tomato', farmer_name:'River Farm', category:'Vegetables', price:60, stock:0 },
];
const search = filters => searchProducts(items, { ...defaultSearch, ...filters }, Date.parse('2026-12-03')).map(item => item.id);
test('shop combines multiword grower search, categories, stock, price ceiling and sorting', () => {
  assert.deepEqual(search({ query:'  BASIL River ' }), ['a']);
  assert.deepEqual(search({ category:'herbs', deal:'medium' }), ['a','c']);
  assert.deepEqual(search({ sort:1 }), ['b','a','c']);
  assert.deepEqual(search({ sort:2 }), ['c','a','b']);
  assert.deepEqual(search({}), ['a','b','c']);
});
test('budget items are independent of price drops, and deals expire', () => {
  assert.deepEqual(search({ deal:'drops' }), ['a']);
  assert.deepEqual(search({ deal:'small' }), ['b']);
  assert.deepEqual(search({ deal:'medium', query:'river' }), ['a']);
  const prices = [49.99,50,99.99,100,100.01].map(price => ({ ...items[0], price }));
  assert.deepEqual(searchProducts(prices,{...defaultSearch, deal:'medium'}).map(x => x.price),[50,99.99,100]);
  assert.equal(priorPrice(items[0], Date.parse('2026-12-08')), undefined);
  assert.equal(priorPrice({ ...items[0], previous_price:50 }, Date.parse('2026-12-02')), undefined);
});
test('a guest cart joins an account once and never supplies prices or addresses', () => {
  const guest = restoreLines(JSON.stringify([{ id:'a', title:'Basil', quantity:2, price:1, address:'fixture' },
    { id:'a', title:'Basil', quantity:-1 }, { id:'b', title:'Spinach', quantity:1 }]));
  assert.deepEqual(guest[0], { id:'a', title:'Basil', quantity:2 });
  const account = [{ id:'a', title:'Basil', quantity:3 }];
  const merged = mergeLines(account, guest);
  assert.deepEqual(merged, [account[0], guest[1]]);
  assert.deepEqual(mergeLines(merged, guest), merged);
  assert.deepEqual(restoreLines('oops'), []);
});

test('preview products are searchable and pack sizes stay explicit', () => {
  const demos = [...items, { ...items[0], id:'sample', is_demo:true, unit:'250 g' }];
  assert.deepEqual(searchProducts(demos, defaultSearch).map(x => x.id), ['a','b','c','sample']);
  assert.equal(searchProducts(demos, { ...defaultSearch, query:'250 g' })[0].id, 'sample');
  assert.equal(packSize('per kg'), '1 kg');
  assert.equal(packSize('250 g'), '250 g');
  assert.equal(packSize('bunch'), '1 bunch');
});
test('delivery summaries show the area and avoid repeating the state', () => {
  assert.equal(deliveryLocation('Laxmi Nagar, Delhi', 'Delhi', '110092'), 'Laxmi Nagar, Delhi, 110092');
  assert.equal(deliveryLocation('Delhi', 'DELHI', '110092'), 'Delhi, 110092');
  assert.equal(deliveryLocation('Pune', 'Maharashtra', '411001'), 'Pune, Maharashtra, 411001');
});
test('the grid uses available space independently of the product count', () => {
  for (const [width, count] of [[320,1],[390,1],[480,2],[768,3],[1024,3],[1280,4],[1440,5],[1920,5]]) {
    assert.equal(marketLayout(width).columns, count);
  }
});

test('In progress covers the complete order lifecycle before delivery', () => {
  for (const status of ['pending', 'confirmed', 'processing', 'out_for_delivery', 'shipped']) {
    assert.equal(matchesOrderStatus(status, 'active'), true);
  }
  for (const status of ['cancelled', 'delivered']) {
    assert.equal(matchesOrderStatus(status, 'active'), false);
    assert.equal(matchesOrderStatus(status, status), true);
  }
  assert.equal(matchesOrderStatus('shipped', 'out_for_delivery'), true);
});

test('recommendations keep in-stock grower listings ahead of previews and omit the open listing', () => {
  const preview = { ...items[0], is_demo:true, id:'preview', farmer_id:null };
  assert.deepEqual(relatedProduce([preview, ...items],items[0],4).map(p => p.id),['c','b','preview']);
  assert.equal(relatedProduce(items,items[0],1).length,1);
});

test('checkout totals use live prices in paise, exclude previews and block changed stock', () => {
  const basket = [{ id:'a', quantity:3 }, { id:'b', quantity:2 }, { id:'c', quantity:1 }];
  const stock = [{ ...items[0], price:19.95 }, { ...items[1], price:10.05 }, { ...items[2], is_demo:true }];
  const ready = cartSummary(basket, stock, Date.parse('2026-12-05'));
  assert.equal(ready.units, 5);
  assert.equal(ready.total, 79.95);
  assert.equal(ready.savings, 240.15);
  assert.equal(ready.blocked, false);
  assert.deepEqual(ready.payable.map(p => p.id), ['a','b']);
  assert.equal(cartSummary(basket, stock.slice(1)).blocked, true);
  assert.equal(cartSummary([{ id:'b', quantity:3 }], stock).blocked, true);
  assert.equal(cartSummary([basket[2]], stock).payable.length, 0);
});

test('bill counts each charge once in paise and measures the minimum against discounted items', () => {
  assert.deepEqual(checkoutAmounts(12.25), { tax:0, delivery:0, handling:0, minimum:0, remaining:0, total:12.25 });
  const terms = { tax_added_paise:115, delivery_paise:1000, handling_paise:50, minimum_order_paise:5000 };
  assert.deepEqual(checkoutAmounts(40.05, terms), { tax:1.15, delivery:10, handling:0.5, minimum:50, remaining:9.95, total:51.7 });
  assert.equal(checkoutAmounts(50, terms).remaining, 0);
});
