import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const code=ts.transpileModule(fs.readFileSync(new URL('../src/utils/appNavigation.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
for(const mode of ['firebase','postgres'])test('inventory is separate in '+mode+' navigation',()=>{
 const exports={};vm.runInNewContext(code,{exports,process:{env:{EXPO_PUBLIC_HYGROW_DATA_BACKEND:mode}}});
 const farmer=exports.getPrimaryNavigation('farmer',{aiTools:{enabled:true},inventory:{enabled:false}});assert.ok(farmer.some(item=>item.key==='inventory'));assert.ok(!farmer.some(item=>item.key==='market'));
 const admin=exports.getPrimaryNavigation('admin');assert.ok(admin.some(item=>item.key==='inventory'));assert.ok(admin.some(item=>item.key==='market'));
 assert.ok(admin.some(item=>item.key==='orders')); assert.equal(admin.find(item=>exports.isPrimaryDestinationActive(item,'/orders/example','admin')).key,'orders');
 const customer=exports.getPrimaryNavigation('customer');assert.ok(customer.some(item=>item.key==='market'));assert.ok(!customer.some(item=>item.key==='inventory'));
 const inventory=admin.find(item=>item.key==='inventory'),market=admin.find(item=>item.key==='market');assert.equal(exports.isPrimaryDestinationActive(inventory,'/inventory/edit','admin'),true);assert.equal(exports.isPrimaryDestinationActive(market,'/inventory/edit','admin'),false);
});
