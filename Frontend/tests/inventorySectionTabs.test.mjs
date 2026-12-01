import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as jsxRuntime from 'react/jsx-runtime';
import ts from 'typescript';
import {inventorySectionHref} from '../src/utils/inventorySections.ts';
const source=fs.readFileSync(new URL('../src/components/inventory/InventorySectionTabs.tsx',import.meta.url),'utf8');
function load(platform){const modules={'react/jsx-runtime':jsxRuntime,'react-native':{View:'View',Text:'Text',StyleSheet:{create:value=>value},Platform:{OS:platform}},'lucide-react-native':{Boxes:'Boxes',Store:'Store'},'../PressableScale':{PressableScale:'PressableScale'},'../../theme/theme':{useThemeColors:()=>({}),spacing:{sm:8,lg:24},borderRadius:{sm:8,lg:16}},'../../utils/inventorySections':{inventorySectionHref}};const exports={};vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS}}).outputText,{exports,require:name=>modules[name]||{}});return exports.InventorySectionTabs;}
test('inventory page links expose distinct URLs, current page, and modified-click behavior',()=>{
 const calls=[];const tabs=load('web')({selected:'listed',availableCount:2,listedCount:1,onSelect:key=>calls.push(key)});const [available,listed]=tabs.props.children;
 assert.equal(available.props.href,'/inventory');assert.equal(listed.props.href,'/inventory/listed');assert.equal(listed.props['aria-current'],'page');assert.equal(listed.props.accessibilityLabel,'Listed items, 1 batch');
 let prevented=false;available.props.onPress({preventDefault:()=>{prevented=true;}});assert.equal(prevented,true);assert.deepEqual(calls,['available']);listed.props.onPress({ctrlKey:true,preventDefault:()=>assert.fail('Modified click must remain a real link')});assert.deepEqual(calls,['available']);
});
test('native inventory tabs retain selected-state semantics without a web href',()=>{
 const tabs=load('ios')({selected:'available',availableCount:2,listedCount:1,onSelect:()=>{}});const [available]=tabs.props.children;assert.equal(available.props.accessibilityRole,'button');assert.equal(available.props.accessibilityState.selected,true);assert.equal(available.props.href,undefined);
});
