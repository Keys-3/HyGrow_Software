import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
const source=fs.readFileSync(new URL('../app/(tabs)/inventory/edit.js',import.meta.url),'utf8');
const ast=ts.createSourceFile('edit.jsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JSX);let action;
function visit(node){if(ts.isVariableDeclaration(node)&&node.name.getText(ast)==='handleSave')action=node.initializer.getText(ast);ts.forEachChild(node,visit);}visit(ast);
function harness({isEditing=true,quantity='7',fail=false}={}){
 const calls=[],errors=[];
 const save=vm.runInNewContext('('+action+')',{loading:false,waitingForItem:false,validateForm:()=>true,quantity,name:'Fresh Methi',description:'New harvest',category:'Herbs',unit:'bundle',price:'42',imageUrl:'',usesCoolifyAccounts:true,isEditing,inventoryId:'stock',editingItem:{id:'stock',quantity:1,price_per_unit:10},setLoading:()=>{},setError:error=>errors.push(error),getPublicProducePhotoUrl:()=>null,updateInventoryItem:async(id,data)=>{calls.push(['save',id,data]);if(fail)throw Error('Save failed');},addInventoryItem:async data=>{calls.push(['create',data]);return {...data,id:'new-stock'};},listItemToMarket:async item=>calls.push(['publish',item]),goBack:()=>calls.push(['back'])});
 return {save,calls,errors};
}
test('save and list publishes the current stock and price after saving the draft',async()=>{
 const h=harness();await h.save(true);assert.equal(h.calls[0][0],'save');assert.equal(h.calls[0][2].quantity,7);assert.equal(h.calls[0][2].price_per_unit,42);assert.equal(h.calls[1][0],'publish');assert.equal(h.calls[1][1].quantity,7);assert.equal(h.calls[2][0],'back');
});
test('new in-stock harvests can be created and listed in one action',async()=>{
 const h=harness({isEditing:false});await h.save(true);assert.equal(h.calls[0][0],'create');assert.equal(h.calls[1][0],'publish');assert.equal(h.calls[1][1].id,'new-stock');
});
test('zero stock and failed saves cannot publish a listing',async()=>{
 const empty=harness({quantity:'0'});await empty.save(true);assert.equal(empty.calls.length,0);assert.match(empty.errors.at(-1),/Add stock/);
 const failure=harness({fail:true});await failure.save(true);assert.equal(failure.calls.length,1);assert.equal(failure.errors.at(-1),'Save failed');
});
