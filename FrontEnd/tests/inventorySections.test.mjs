import test from 'node:test';
import assert from 'node:assert/strict';
import { selectInventorySection, inventorySectionHref } from '../src/utils/inventorySections.ts';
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
