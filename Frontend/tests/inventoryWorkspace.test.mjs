import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as sections from '../src/utils/inventorySections.ts';
const source=fs.readFileSync(new URL('../src/components/inventory/InventoryWorkspace.js',import.meta.url),'utf8');
const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const theme=new Proxy({adapt:(_,light)=>light},{get:(target,key)=>target[key]??'#123456'});
function render(section, selectData = items => items){const routes=[];const state={user:{id:'admin',role:'admin'},adminSelectedFarmerId:'farmer-a'};const data=selectData([{id:'ready',farmer_id:'farmer-a',is_listed:false,quantity:5,name:'Methi'},{id:'empty',farmer_id:'farmer-a',is_listed:false,quantity:0,name:'Basil'},{id:'listed',farmer_id:'farmer-a',is_listed:true,quantity:2,name:'Lettuce'},{id:'other-owner',farmer_id:'farmer-b',is_listed:true,quantity:9,name:'Other'}]);
 const jsx=(type,props)=>({type,...props});const native=new Proxy({StyleSheet:{create:value=>value},Platform:{OS:'web',select:options=>options.web||options.default},useWindowDimensions:()=>({width:360})},{get:(target,key)=>target[key]??key});
 const modules={react:{useMemo:fn=>fn(),useCallback:fn=>fn,useEffect:()=>{},useState:initial=>[initial,()=>{}]},'react/jsx-runtime':{jsx,jsxs:jsx,Fragment:'Fragment'},'react-native':native,'expo-router':{useRouter:()=>({replace:href=>routes.push(href),push:href=>routes.push(href)}),useFocusEffect:()=>{}},'lucide-react-native':{},'../../utils/inventorySections':sections,'./InventorySectionTabs':{InventorySectionTabs:'SectionTabs'},'../../utils/appNavigation':{canOpenMarketOrders:()=>true},'../../hooks/useInventory':{default:()=>({inventory:data,loading:false,error:null,fetchInventory:()=>()=>{}})},'../../hooks/useAdminUsers':{default:()=>({users:[]})},'../../store/useAppStore':{default:selector=>selector(state)},'../../services/coolifyAccount':{usesCoolifyAccounts:false},'../../theme/theme':{useThemeColors:()=>theme,spacing:{sm:8,md:16,lg:24},borderRadius:{sm:8,md:12,lg:16},typography:{body:{},bodySmall:{},caption:{}}},'../CommercePage':{CommercePageHeader:'Header',CommerceToolbar:'Toolbar'},'../../utils/helpers':{},'../../utils/produceImages':{},'../PressableScale':{},'../StatusBadge':{},'../SafeImage':{}};
 const exports={};vm.runInNewContext(code,{exports,require:name=>modules[name]?.default?{__esModule:true,...modules[name]}:modules[name]||{}});const root=exports.default({section});return{list:root.children.find(child=>child?.ListHeaderComponent),routes};}
test('available and listed screens retain the selected admin farmer scope and independent defaults',()=>{
 const available=render('available');assert.deepEqual(Array.from(available.list.data,item=>item.id),['ready']);
 const listed=render('listed');assert.deepEqual(Array.from(listed.list.data,item=>item.id),['listed']);
 const tabs=listed.list.ListHeaderComponent.children.find(node=>node?.type==='SectionTabs');assert.equal(tabs.availableCount,2);assert.equal(tabs.listedCount,1);assert.equal(tabs.selected,'listed');
 tabs.onSelect('available');tabs.onSelect('listed');assert.deepEqual(listed.routes,['/inventory','/inventory/listed']);
});

test('empty listed inventory opens the next step for the selected grower', () => {
  const withStock = render('listed', items => items.filter(item => !item.is_listed));
  const withoutStock = render('listed', items => items.filter(item => item.farmer_id === 'farmer-b'));
  for (const [view, label, destination] of [
    [withStock, 'Open available stock', '/inventory'],
    [withoutStock, 'Add first batch', '/(tabs)/inventory/edit?returnTo=listed'],
  ]) {
    const action = view.list.ListEmptyComponent.children.find(child => child?.accessibilityRole === 'button');
    assert.equal(action.children.children, label);
    action.onPress();
    assert.deepEqual(view.routes, [destination]);
  }
});
