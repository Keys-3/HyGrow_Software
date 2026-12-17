import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import ts from 'typescript';
const colors={surface:'#1c1c1c',surfaceLight:'#292929',border:'#444',primary:'#8ac7a1',text:'#f2f2f2',textSecondary:'#bbb',textMuted:'#999',background:'#121212'};
function load(path, overrides = {}){
 const modules={react:{...React,__esModule:true,default:React,useMemo:fn=>fn()},'react/jsx-runtime':jsxRuntime,'react-native':{Platform:{OS:'web'},useWindowDimensions:()=>({width:390,fontScale:1}),StyleSheet:{create:styles=>styles},View:'View',Text:'Text',TextInput:'TextInput',ScrollView:'ScrollView',ActivityIndicator:'ActivityIndicator'},'lucide-react-native':{Search:'Search',X:'X',Boxes:'Boxes',ShoppingBag:'ShoppingBag',ClipboardList:'ClipboardList',ArrowLeft:'ArrowLeft',ChevronRight:'ChevronRight'},'./PressableScale':{default:'PressableScale',PressableScale:'PressableScale'},'./layout/PageScrollView':{PageScrollView:'PageScrollView'},'../theme/theme':{useThemeColors:()=>colors,spacing:{xs:4,sm:8,md:16,lg:24,xl:32,xxl:48},borderRadius:{sm:8,md:12,lg:16,xl:24},typography:{body:{},bodySmall:{},display:{}}}};
 const source=fs.readFileSync(new URL('../src/components/'+path,import.meta.url),'utf8');const exports={};vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,require:name=>overrides[name]??modules[name]??{}});return exports;
}
const collect=(element,predicate)=>Array.isArray(element)?element.flatMap(child=>collect(child,predicate)):React.isValidElement(element)?[...(predicate(element)?[element]:[]),...collect(element.props.children,predicate)]:[];
function assertNoRawViewText(element){if(Array.isArray(element))return element.forEach(assertNoRawViewText);if(!React.isValidElement(element))return;if(element.type!=='Text'){React.Children.forEach(element.props.children,child=>{assert.notEqual(typeof child,'string','raw string under '+String(element.type));assert.notEqual(typeof child,'number','raw number under '+String(element.type));});}React.Children.forEach(element.props.children,child=>{if(React.isValidElement(child))assertNoRawViewText(child);});}
test('Settings rows safely render blank, punctuation, numbers and nested controls',()=>{
 const {SettingsRow}=load('SettingsLayout.js');
 for(const child of ['', '.',0,'Connected',null,false,React.createElement('Switch',{value:true})]){
  const row=SettingsRow({title:'Notifications',description:'Choose alerts',onPress:()=>{},children:child});assertNoRawViewText(row);
  if(child===0)assert.ok(collect(row,node=>node.type==='Text'&&node.props.children===0).length);
 }
});
test('commerce filters announce selection and preserve search, clear and filter interactions',()=>{
 const {CommerceToolbar}=load('CommercePage.tsx');const changes=[];
 const toolbar=CommerceToolbar({search:'methi',onSearch:value=>changes.push(['search',value]),searchLabel:'Search inventory',filters:[{key:'all',label:'All',count:2},{key:'listed',label:'Listed',count:1}],selected:'listed',onSelect:value=>changes.push(['filter',value]),resultLabel:'1 batch'});
 assertNoRawViewText(toolbar);
 const input=collect(toolbar,node=>node.type==='TextInput')[0];input.props.onChangeText('basil');
 const buttons=collect(toolbar,node=>node.type==='PressableScale');buttons.find(node=>node.props.accessibilityLabel==='Clear search').props.onPress();
 const selected=buttons.find(node=>node.props.accessibilityLabel==='Listed, 1');assert.equal(selected.props.accessibilityState.selected,true);assert.equal(selected.props['aria-pressed'],true);selected.props.onPress();
 assert.deepEqual(changes,[['search','basil'],['search',''],['filter','listed']]);
});
test('commerce loading actions remain labelled and disabled while refreshing',()=>{
 const {CommercePageHeader}=load('CommercePage.tsx');const header=CommercePageHeader({title:'Orders',subtitle:'Review orders',actionLabel:'Refresh',onAction:()=>{},busy:true});assertNoRawViewText(header);
 assert.equal(collect(header,node=>node.type==='PressableScale')[0].props.disabled,true);
 assert.equal(collect(header,node=>node.type==='ActivityIndicator').length,1);
});

test('the cart omits its payment panel cleanly when there is no payment or error', () => {
  const component = name => '../../../src/components/' + name;
  const hook = name => '../../../src/hooks/' + name;
  const flow = { payment: undefined, error: '' };
  const { default: CartScreen } = load('../../app/(tabs)/market/cart.tsx', {
    react: { useMemo: callback => callback(), useCallback: callback => callback,
      useRef: value => ({ current: value }), useState: value => [value, () => {}] },
    'expo-router': { useRouter: () => ({}), useFocusEffect: () => {} },
    '../../../src/store/useAppStore': selector => selector({}),
    '../../../src/theme/theme': { useThemeColors: () => colors },
    '../../../src/utils/marketShop': {
      cartSummary: () => ({ lines: [], payable: [] }),
      checkoutAmounts: () => ({ remaining: 0 }),
    },
    [component('PressableScale')]: { PressableScale: 'PressableScale' },
    [component('AccountWorkspace')]: { useAccountWorkspace: () => null },
    [component('DeliveryAddresses')]: { addressesFor: () => [] },
    [component('MarketCart')]: { useMarketCart: () => ({ items: [], ready: true }) },
    [component('RazorpayPayment')]: { useRazorpayPayment: () => flow, RazorpayPayment: 'RazorpayPayment' },
    [hook('useCheckoutCustomer')]: { useCheckoutCustomer: () => ({}) },
    [hook('useInventory')]: () => ({ listings: [] }),
  });

  const { type: CartContents } = CartScreen();
  const findPaymentPanel = element => collect(element, node => node.type === 'RazorpayPayment');
  const empty = CartContents();
  assertNoRawViewText(empty);
  assert.equal(findPaymentPanel(empty).length, 0);

  flow.error = 'Payment could not be checked.';
  assert.equal(findPaymentPanel(CartContents()).length, 1);
  flow.error = '';
  flow.payment = { status: 'pending' };
  assert.equal(findPaymentPanel(CartContents()).length, 1);
});
