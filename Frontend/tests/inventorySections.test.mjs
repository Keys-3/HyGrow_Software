import test from 'node:test';
import assert from 'node:assert/strict';
import { selectInventorySection, inventorySectionHref, inventoryMoney, inventoryPricePaise, inventoryProceeds, inventoryQuantity, harvestsToRecord } from '../src/utils/inventorySections.ts';
import { isPrimarySectionRoot } from '../src/utils/appNavigation.ts';
const items=[{id:'ready',name:'Methi',category:'Herbs',quantity:5,is_listed:false},{id:'unlisted-empty',name:'Basil',quantity:0,is_listed:false},{id:'published',name:'Methi',quantity:3,is_listed:true},{id:'published-empty',name:'Lettuce',quantity:0,is_listed:true}];
test('listed and unlisted pages never mix records, regardless of search or stock filter',()=>{
 const available=selectInventorySection(items,'available','all');const listed=selectInventorySection(items,'listed','all');
 assert.deepEqual(available.map(item=>item.id),['ready','unlisted-empty']);assert.deepEqual(listed.map(item=>item.id),['published','published-empty']);
 assert.deepEqual(selectInventorySection(items,'available','in-stock','methi').map(item=>item.id),['ready']);
 assert.deepEqual(selectInventorySection(items,'listed','in-stock','methi').map(item=>item.id),['published']);
 assert.equal(available.some(item=>listed.includes(item)),false);
});
test('empty batches remain reachable for restocking and publishing moves an item between pages',()=>{
 assert.equal(selectInventorySection(items,'available','out-of-stock')[0].id,'unlisted-empty');
 assert.equal(selectInventorySection(items,'listed','out-of-stock')[0].id,'published-empty');
 const updated=items.map(item=>item.id==='ready'?{...item,is_listed:true}:item);
 assert.equal(selectInventorySection(updated,'available','all').some(item=>item.id==='ready'),false);
 assert.equal(selectInventorySection(updated,'listed','all').some(item=>item.id==='ready'),true);
 assert.equal(items[0].is_listed,false);
});
test('both inventory pages have distinct deep links and permit primary drawer navigation',()=>{
 assert.equal(inventorySectionHref('available'),'/inventory');assert.equal(inventorySectionHref('listed'),'/inventory/listed');
 assert.equal(isPrimarySectionRoot('/inventory/listed'),true);
});

test('Plant Logs imports exclude active, ended and already recorded cycles, newest first', () => {
  const cycles = [
    { id: 'old', status: 'harvested', endedAt: 1 },
    { id: 'live', status: 'active' },
    { id: 'added', status: 'harvested', endedAt: 4 },
    { id: 'new', status: 'harvested', endedAt: 3 },
    { id: 'ended', status: 'ended', endedAt: 5 },
  ];
  const pending = harvestsToRecord(cycles, [{ harvest_cycle_id: 'added' }]);
  assert.deepEqual(pending.map(row => row.id), ['new', 'old']);
  assert.equal(cycles[0].id, 'old');
});

test('grower share and delivery share conserve the total down to the paise', () => {
  assert.deepEqual(inventoryProceeds('65.50', '24'), { value: 1572, grower: 1257.6, platform: 314.4 });
  assert.deepEqual(inventoryProceeds('10.03', '1'), { value: 10.03, grower: 8.02, platform: 2.01 });
  assert.equal(inventoryMoney(1257.6), '₹1,257.60');
  assert.equal(inventoryMoney(100000), '₹1,00,000');
  assert.equal(inventoryQuantity(21, 'bundle'), '21 bundles');
  assert.equal(inventoryQuantity(1, 'bundle'), '1 bundle');
  assert.equal(inventoryQuantity(5, 'kg'), '5 kg');
  for (const price of ['', '0', '-3', '1e3', '0.001', '20000000']) {
    assert.equal(inventoryPricePaise(price), null);
    assert.equal(inventoryProceeds(price, '5'), null);
  }
  for (const quantity of ['', '0', '1.3', '2000000']) assert.equal(inventoryProceeds('3', quantity), null);
});
