import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { accountForAdminSection, canOpenMarketInventory, canOpenMarketOrders, getPrimaryNavigation, getDesktopSidebarMetrics, hasStackHistory, isPrimaryDestinationActive, isPrimarySectionRoot } from '../src/utils/appNavigation.ts';

const route = readFileSync(new URL('../app/(tabs)/_layout.js', import.meta.url), 'utf8');
const transitionProvider = readFileSync(new URL('../src/components/transitions/ScreenTransitionProvider.tsx', import.meta.url), 'utf8');
const transpile = (source) => ts.transpileModule(source, {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
});
const { outputText } = transpile(route);
const { outputText: transitionCode } = transpile(transitionProvider);
const require = createRequire(import.meta.url);
const { StackRouter } = require('../node_modules/expo-router/build/react-navigation/routers/StackRouter.js');
const CommonActions = require('../node_modules/expo-router/build/react-navigation/routers/CommonActions.js');

function mountTabs(platform, { width = 1200, pathname = '/dashboard', index = 0, childIndex, params, focused = true, role = 'farmer', adminSelection } = {}) {
  const jsx = (type, props) => ({ type, props });
  const Tabs = Object.assign(() => null, { Screen: 'Screen', Protected: 'Protected' });
  const Stack = Object.assign(() => null, { Screen: 'Screen', Protected: 'Protected' });
  const modules = {
    'react/jsx-runtime': { jsx, jsxs: jsx },
    react: { useMemo: (create) => create(), useRef: current => ({ current }), useState: initial => [adminSelection ?? initial, () => {}] },
    'react-native': {
      Platform: { OS: platform, select: (options) => options[platform] ?? options.default },
      StyleSheet: { create: (styles) => styles },
      useWindowDimensions: () => ({ width }),
      Text: 'Text',
      View: 'View',
    },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0 }) },
    'expo-router': {
      Tabs,
      Stack,
      useIsFocused: () => focused,
      usePathname: () => pathname,
      useRootNavigationState: () => ({ index: 0, routes: [{ state: { index, routes: [{}, {}].map(() => ({
        params, state: childIndex === undefined ? undefined : { index: childIndex, routes: [{}, {}] },
      })) } }] }),
      useRouter: () => ({}),
    },
    '../../src/components/AdminSection': { AdminSection: 'AdminSection', adminSections: { dashboard: 'dashboard', orders: 'orders' } },
    '../../src/hooks/useAuth': () => ({ user: { role, id: 'account-id', emailVerified: true }, isAuthenticated: true, authInitialized: true }),
    '../../src/components/VerificationRequired': { needsVerification: user => !user.emailVerified },
    '../../src/hooks/useAdminSelection': { useAdminSelection: () => ({ account: adminSelection?.account, select() {} }) },
    '../../src/store/useAppStore': () => () => {},
    '../../src/theme/theme': { useThemeColors: () => ({}), borderRadius: {} },
    '../../src/components/transitions/ThemeTransition': { useThemeSwitch: () => () => {} },
    '../../src/components/transitions/ScreenTransitionProvider': { useDetailScreenTransition: () => ({ animation: 'slide_from_right' }) },
    '../../src/utils/appNavigation': { accountForAdminSection, getDesktopSidebarMetrics, isPrimarySectionRoot, hasStackHistory },
  };
  const exports = {};
  runInNewContext(outputText, {
    exports,
    require: (name) => modules[name] ?? (() => null),
  });

  function findTabs(element) {
    if (element?.type === Tabs || element?.type === Stack) return element;
    const children = element?.props?.children;
    return (Array.isArray(children) ? children : [children]).map(child =>
      child ? findTabs(child) : null
    ).find(Boolean);
  }

  const rendered = exports.default().props.children;
  const navigator = findTabs(rendered.props.children(() => {}, false));
  return {
    ...navigator.props,
    nativeStack: navigator.type === Stack,
    drawerAvailable: rendered.props.enabled,
    canSwipeOpen: rendered.props.canSwipeOpen,
    keepSectionOnBack: rendered.props.keepSectionOnBack,
    focus: (value) => { focused = value; },
  };
}

test('web tab scenes retain their children and hide on blur', () => {
  const tabs = mountTabs('web');
  const child = { name: 'Dashboard scene' };
  const scene = tabs.screenLayout({ children: child });
  const render = () => scene.type(scene.props);
  const isHidden = (view) => view.props.style.some((style) => style?.display === 'none');

  assert.equal(isHidden(render()), false);
  assert.equal(render().props.dataSet.hygrowFocusedScene, 'true');
  tabs.focus(false);
  assert.equal(isHidden(render()), true);
  assert.equal(render().props.dataSet, undefined);
  assert.equal(render().props.children, child);
  tabs.focus(true);
  assert.equal(isHidden(render()), false);
});

test('native sections use a stack with platform back gestures and native scene handling', () => {
  for (const platform of ['android', 'ios']) {
    const tabs = mountTabs(platform);
    assert.equal(tabs.nativeStack, true);
    assert.equal(tabs.screenLayout, undefined);
    assert.equal(tabs.backBehavior, undefined);
    assert.equal(tabs.screenOptions.gestureEnabled, true);
  }
});

test('the compact drawer can swipe open on primary roots and leaves stacked screens to Back', () => {
  for (const platform of ['android', 'ios']) {
    for (const pathname of ['/dashboard', '/ai', '/plants', '/inventory/listed', '/settings']) {
      const root = mountTabs(platform, { width: 390, pathname });
      assert.equal(root.drawerAvailable, true);
      assert.equal(root.canSwipeOpen, true);
    }
    for (const input of [
      { pathname: '/dashboard/temperature' },
      { pathname: '/settings', index: 1 },
      { pathname: '/settings', params: { section: 'account' } },
      { pathname: '/plants', params: { view: 'trends' } },
      { pathname: '/orders' }, // Farmer order management is reached through Inventory.
      { pathname: '/market/cart', role: 'customer', childIndex: 1 },
    ]) {
      const detail = mountTabs(platform, { width: 390, ...input });
      assert.equal(detail.drawerAvailable, input.role !== 'customer');
      assert.equal(detail.canSwipeOpen, false);
    }
    const cartRoot = mountTabs(platform, { width: 390, pathname: '/market/cart', role: 'customer', childIndex: 0 });
    // The customer tab bar is always visible. Keep the drawer gesture for grower workspaces.
    assert.equal(cartRoot.drawerAvailable, false);
    assert.equal(cartRoot.canSwipeOpen, false);
  }
  assert.equal(mountTabs('ios', { width: 1024 }).drawerAvailable, false);
  assert.equal(mountTabs('android', { width: 1024 }).keepSectionOnBack, true);
  assert.equal(mountTabs('ios', { width: 390, focused: false }).drawerAvailable, false);
});

test('web tabs retain each visit in browser history', () => {
  assert.equal(mountTabs('web').nativeStack, false);
  assert.equal(mountTabs('web').backBehavior, 'fullHistory');
});

function mountTransition(platform) {
  const router = StackRouter({});
  const config = { routeGetIdList: {} };
  let shell = {
    type: 'stack', key: 'stack-shell', stale: false, routeKeySeq: 3, index: 2,
    routeNames: ['market', 'settings', 'manage-devices'],
    routes: [
      { key: 'market-1', name: 'market' },
      { key: 'settings-2', name: 'settings', params: { section: 'permissions' } },
      { key: 'manage-devices-3', name: 'manage-devices' },
    ],
  };
  const actions = [];
  let pathname = '/manage-devices';
  let section;
  const pendingScroll = { current: null };
  const scrollRegion = { clientHeight: 400, scrollHeight: 1000, scrollTop: 200, overflowY: 'auto', children: [] };
  const nestedRegion = { clientHeight: 200, scrollHeight: 400, scrollTop: 80, overflowY: 'auto', children: [] };
  scrollRegion.children.push(nestedRegion);
  function apply(action) {
    const result = router.getStateForAction(shell, action, config);
    if (!result?.state) return false;
    shell = result.state;
    return true;
  }
  const exports = {};
  const modules = {
    'react/jsx-runtime': { jsx: (_, props) => props.value },
    react: {
      createContext: () => ({ Provider: {} }), useCallback: callback => callback,
      useRef: () => pendingScroll, useEffect: callback => callback(),
    },
    'react-native': { Platform: { OS: platform } },
    'expo-router/react-navigation': { CommonActions },
    '../../utils/appNavigation': { hasStackHistory },
    'expo-router': {
      useNavigationContainerRef: () => ({
        getRootState: () => ({ index: 0, routes: [{ name: '(tabs)', state: shell }] }),
        dispatch: (action) => {
          assert.equal(action.target, shell.key);
          assert.equal(apply(action), true);
          actions.push(action.type);
        },
      }),
      usePathname: () => pathname,
      useGlobalSearchParams: () => ({ section }),
      useRouter: () => ({ push: (href) => {
        actions.push(href);
        const url = new URL(href, 'https://hygrow.test');
        assert.equal(apply(router.actionCreators.push(url.pathname.slice(1), Object.fromEntries(url.searchParams))), true);
      } }),
    },
  };
  runInNewContext(transitionCode, {
    exports, require: name => modules[name],
    document: { querySelector: () => ({ children: [scrollRegion] }) },
    window: {
      getComputedStyle: element => ({ overflowY: element.overflowY }),
      requestAnimationFrame: callback => { callback(); return 1; },
    },
  });
  return {
    navigate: exports.ScreenTransitionProvider({}),
    focusPath: (path, settingsSection) => {
      pathname = path;
      section = settingsSection;
      return exports.ScreenTransitionProvider({});
    },
    scrollRegion,
    nestedRegion,
    back: () => apply(CommonActions.goBack()),
    routes: () => Array.from(shell.routes, ({ name, params }) => [name, params]),
    nestedRouteNames: () => Array.from(shell.routes[shell.index].state?.routes ?? [], route => route.name),
    actions,
  };
}

test('a native sidebar switch clears old details, while a pushed Settings detail can go back', () => {
  for (const platform of ['android', 'ios']) {
    const navigation = mountTransition(platform);
    navigation.navigate('/settings', 'Settings', 'sidebar');
    assert.deepEqual(navigation.actions, ['RESET']);
    assert.deepEqual(navigation.routes(), [['settings', undefined]]);
    assert.equal(navigation.back(), false);

    navigation.navigate('/settings?section=account', 'Account', 'section');
    assert.deepEqual(navigation.routes(), [['settings', undefined], ['settings', { section: 'account' }]]);
    assert.equal(navigation.back(), true);
    assert.deepEqual(navigation.routes(), [['settings', undefined]]);
  }
});

test('choosing Cart in the native sidebar leaves Cart as the only nested screen', () => {
  const navigation = mountTransition('android');
  navigation.focusPath('/market/cart');
  navigation.navigate('/market/cart', 'Cart', 'sidebar');
  assert.deepEqual(navigation.actions, ['RESET']);
  assert.deepEqual(navigation.routes(), [['market', undefined]]);
  assert.deepEqual(navigation.nestedRouteNames(), ['cart']);
  assert.equal(navigation.back(), false);
});

test('native section shortcuts discard the previous stack while detail shortcuts push', () => {
  const navigation = mountTransition('ios');
  navigation.navigate('/settings', 'Settings', 'tab');
  assert.deepEqual(navigation.routes(), [['settings', undefined]]);
  navigation.focusPath('/settings')('/manage-devices', 'Manage devices', 'section');
  assert.deepEqual(navigation.routes(), [['settings', undefined], ['manage-devices', {}]]);
  assert.equal(navigation.back(), true);
  assert.deepEqual(navigation.routes(), [['settings', undefined]]);
});

test('sidebar navigation on the web retains the normal browser history entry', () => {
  const navigation = mountTransition('web');
  navigation.navigate('/settings', 'Settings', 'sidebar');
  assert.deepEqual(navigation.actions, ['/settings']);
  assert.equal(navigation.scrollRegion.scrollTop, 200);
  navigation.focusPath('/settings');
  assert.equal(navigation.scrollRegion.scrollTop, 0);
  assert.equal(navigation.nestedRegion.scrollTop, 80);
});

test('clicking the active sidebar section scrolls to the top without a history entry', () => {
  const navigation = mountTransition('web');
  const navigate = navigation.focusPath('/settings');
  navigate('/settings', 'Settings', 'sidebar');
  assert.equal(navigation.scrollRegion.scrollTop, 0);
  assert.deepEqual(navigation.actions, []);
});

test('the Settings sidebar item opens the overview from a standalone Settings screen', () => {
  const navigation = mountTransition('web');
  const navigate = navigation.focusPath('/settings', 'permissions');
  navigate('/settings', 'Settings', 'sidebar');
  assert.deepEqual(navigation.actions, ['/settings']);
});

test('secondary routes can open while the app uses its own navigation menu', () => {
  const tabs = mountTabs('web');
  const screens = tabs.children.flatMap(child => child.type === 'Protected' ? child.props.children : [child]);
  assert.equal(tabs.screenOptions.tabBarStyle.display, 'none');
  for (const name of ['plant-log', 'plant-start', 'plant-photo', 'inventory', 'orders', 'analytics']) {
    const screen = screens.find(child => child.props.name === name);
    assert.ok(screen, name);
    assert.notEqual(screen.props.options?.href, null, name);
  }
});

test('desktop and mobile separate farmer inventory from admin and customer marketplace', () => {
  const features = { aiTools: { enabled: true }, inventory: { enabled: true } };
  const expected = ['Dashboard', 'AI Tools', 'Plant Logs', 'Inventory', 'Settings'];
  assert.deepEqual(getPrimaryNavigation('farmer', features).map(item => item.name), expected);
  assert.deepEqual(getPrimaryNavigation('admin').map(item => item.name), ['Management', 'Dashboard', 'AI Tools', 'Plant Logs', 'Inventory', 'Marketplace', 'Orders', 'Settings']);
  const customer = getPrimaryNavigation('customer');
  assert.deepEqual(customer.map(item => item.name), ['Marketplace', 'Cart', 'Orders', 'Settings']);
  assert.deepEqual(customer.filter(item => isPrimaryDestinationActive(item, '/market/cart', 'customer')).map(item => item.name), ['Cart']);
  assert.equal(customer.find(item => item.name === 'Cart').href, '/market/cart');
  assert.equal(customer.find(item => isPrimaryDestinationActive(item, '/orders/order-id', 'customer')).name, 'Orders');
  assert.deepEqual(getPrimaryNavigation('farmer', { aiTools: { enabled: false } }).map(item => item.name), expected);

  const items = getPrimaryNavigation('admin');
  assert.equal(items.find(item => isPrimaryDestinationActive(item, '/management', 'admin')).name, 'Management');
  for (const role of ['admin', 'customer', 'farmer']) {
    const tabs = mountTabs('web', { role, pathname: '/settings' });
    const gate = tabs.children.find(node => node?.props?.children?.props?.name === 'management');
    assert.equal(gate.props.guard, role === 'admin');
  }
  for (const path of ['/market/listing-id']) {
    assert.equal(items.find(item => isPrimaryDestinationActive(item, path)).name, 'Marketplace');
  }
  assert.equal(items.find(item => isPrimaryDestinationActive(item, '/orders/order-id', 'admin')).name, 'Orders');
  assert.equal(items.find(item => isPrimaryDestinationActive(item, '/inventory/edit')).name, 'Inventory');
  assert.equal(getPrimaryNavigation('farmer', features).find(item => isPrimaryDestinationActive(item, '/orders', 'farmer')).name, 'Inventory');
  assert.equal(items.find(item => isPrimaryDestinationActive(item, '/ai/disease')).name, 'AI Tools');
  assert.equal(items.find(item => isPrimaryDestinationActive(item, '/plant-photo')).name, 'Plant Logs');
  assert.equal(items.find(item => isPrimaryDestinationActive(item, '/plant-log')).name, 'Plant Logs');
  assert.equal(items.find(item => isPrimaryDestinationActive(item, '/plant-start')).name, 'Plant Logs');
  assert.equal(canOpenMarketInventory('farmer', features), true);
  assert.equal(canOpenMarketInventory('customer', features), false);
  assert.equal(canOpenMarketInventory('farmer', { inventory: { enabled: false } }), true);
  assert.equal(canOpenMarketOrders('customer'), true);
  assert.equal(canOpenMarketOrders('admin'), false);
});

test('admin can open farmer sections and use the regular Orders screen for a selected account', () => {
  for (const platform of ['web', 'ios', 'android']) {
    const tabs = mountTabs(platform, { role: 'admin', pathname: '/dashboard' });
    assert.ok(tabs.children[0].props.guard);
    const scene = tabs.screenLayout({ route: { name: 'orders' }, children: 'Regular orders' });
    const orders = platform === 'web' ? scene.props.children : scene;
    assert.equal(orders.type, 'AdminSection');
    assert.equal(orders.props.section, 'orders');
    assert.equal(orders.props.selected, undefined);
  }
});

test('admin reuses the selected account across compatible screens without switching sessions', () => {
  for (const role of ['farmer', 'customer']) {
    const account = { uid: 'selected-account', role };
    const tabs = mountTabs('web', { role: 'admin', adminSelection: { owner: 'account-id', account } });
    for (const name of ['orders', 'dashboard']) {
      const regularScreen = {};
      const { props } = tabs.screenLayout({ route: { name }, children: regularScreen }).props.children;
      assert.equal(props.adminId, 'account-id');
      assert.equal(props.children, regularScreen);
      assert.equal(props.selected, name === 'dashboard' && role === 'customer' ? undefined : account);
    }
  }
});
