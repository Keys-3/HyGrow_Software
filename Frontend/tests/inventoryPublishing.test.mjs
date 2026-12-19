import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
const source=fs.readFileSync(new URL('../app/(tabs)/inventory/edit.js',import.meta.url),'utf8');
const ast=ts.createSourceFile('edit.jsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JSX);let action;
function visit(node){if(ts.isVariableDeclaration(node)&&node.name.getText(ast)==='handleSave')action=node.initializer.getText(ast);ts.forEachChild(node,visit);}visit(ast);
function harness({isEditing=true,quantity='7',fail=false,publishFailures=0,photo=null,cycleId,price='42'}={}) {
  const calls=[], errors=[];
  const context = {
    loading:false, waitingForItem:false, saving:{current:false}, validateForm:()=>true, quantity,
    name:'Fresh Methi', description:'New harvest', category:'Herbs', unit:'bundle', price, imageUrl:'',
    listed:false, photo, cycleId, isEditing, itemId:'stock', editingItem:{id:'stock',quantity:1,price_per_unit:10,updated_at:'v1'},
    setLoading:()=>{}, setError:error=>errors.push(error), getPublicProducePhotoUrl:()=>null,
    setCreatedDraft(item) { context.isEditing=true; context.itemId=item.id; context.editingItem=item; },
    async updateInventoryItem(id,data,revision) {
      calls.push(['save',id,data,revision]);
      if(fail) throw Error('Save failed');
      return {...data,id,updated_at:'v2'};
    },
    async addInventoryItem(data) {
      calls.push(['create',data]);
      return {...data,id:'new-stock'};
    },
    async listItemToMarket(item) {
      calls.push(['publish',item]);
      if (publishFailures > 0) { publishFailures--; throw Error('Service unavailable'); }
    },
    goBack:()=>calls.push(['back']),
  };
  return { save:vm.runInNewContext('('+action+')',context), calls, errors };
}
test('save and list publishes the current stock and price after saving the draft',async()=>{
 const h=harness();await h.save(true);assert.equal(h.calls[0][0],'save');assert.equal(h.calls[0][2].quantity,7);assert.equal(h.calls[0][2].price_per_unit,42);assert.equal(h.calls[1][0],'publish');assert.equal(h.calls[1][1].quantity,7);assert.equal(h.calls[2][0],'back');
});
test('new in-stock harvests can be created and listed in one action',async()=>{
 const h=harness({isEditing:false});await h.save(true);assert.equal(h.calls[0][0],'create');assert.equal(h.calls[1][0],'publish');assert.equal(h.calls[1][1].id,'new-stock');
});
test('a grower can save an unpriced Plant Logs harvest and photo without publishing', async () => {
  const h = harness({ isEditing: false, cycleId: 'harvest-id', photo: { base64: 'photo-bytes' }, price: '' });
  await h.save();
  assert.deepEqual(h.calls.map(([type]) => type), ['create', 'back']);
  const item = h.calls[0][1];
  assert.equal(item.harvest_cycle_id, 'harvest-id');
  assert.equal(item.image_base64, 'photo-bytes');
  assert.equal(item.image_url, undefined);
  assert.equal(item.price_per_unit, 0);
});
test('edit and publish each carry the last known inventory revision', async () => {
  const h = harness();
  await h.save(true);
  assert.equal(h.calls[0][3], 'v1');
  assert.equal(h.calls[1][1].updated_at, 'v2');
});
test('zero stock and failed saves cannot publish a listing',async()=>{
 const empty=harness({quantity:'0'});await empty.save(true);assert.equal(empty.calls.length,0);assert.match(empty.errors.at(-1),/Add stock/);
 const failure=harness({fail:true});await failure.save(true);assert.equal(failure.calls.length,1);assert.equal(failure.errors.at(-1),'Save failed');
});

test('retrying publication reuses the stock created by the first attempt', async () => {
  const h = harness({isEditing:false,publishFailures:1});
  await h.save(true);
  assert.match(h.errors.at(-1), /Stock saved/);
  await h.save(true);
  assert.deepEqual(h.calls.map(call => call[0]), ['create', 'publish', 'save', 'publish', 'back']);
  assert.equal(h.calls[2][1], 'new-stock');
});
