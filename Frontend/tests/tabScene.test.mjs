import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { canOpenMarketInventory, canOpenMarketOrders, getPrimaryNavigation, isPrimaryDestinationActive, isPrimarySectionRoot } from '../src/utils/appNavigation.ts';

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

function mountTabs(platform, { width = 1200, pathname = '/dashboard', index = 0, params } = {}) {
  let focused = true;
  const jsx = (type, props) => ({ type, props });
  const Tabs = Object.assign(() => null, { Screen: 'Screen', Protected: 'Protected' });
  const Stack = Object.assign(() => null, { Screen: 'Screen', Protected: 'Protected' });
  let drawerOpened = false;
  const modules = {
    'react/jsx-runtime': { jsx, jsxs: jsx },
    react: { useMemo: (create) => create(), useState: (value) => [value, next => { drawerOpened = next; }] },
    'react-native': {
      Platform: { OS: platform, select: (options) => options[platform] ?? options.default },
      StyleSheet: { create: (styles) => styles },
      useWindowDimensions: () => ({ width }),
      PanResponder: { create: panHandlers => ({ panHandlers }) },
      Text: 'Text',
      View: 'View',
    },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0 }) },
    'react-native-reanimated': { useReducedMotion: () => false },
    'expo-router': {
      Tabs,
      Stack,
      useIsFocused: () => focused,
      usePathname: () => pathname,
      useRootNavigationState: () => ({ index: 0, routes: [{ state: { index, routes: [{}, {}].map(() => ({ params })) } }] }),
      useRouter: () => ({}),
    },
    '../../src/hooks/useAuth': () => ({ user: { role: 'farmer' }, isAuthenticated: true, authInitialized: true }),
    '../../src/store/useAppStore': () => () => {},
    '../../src/theme/theme': { useThemeColors: () => ({}), borderRadius: {} },
    '../../src/components/transitions/ScreenTransitionProvider': { SCREEN_TRANSITION: { detailPushMs: 140 } },
    '../../src/utils/appNavigation': { isPrimarySectionRoot },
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

  const rendered = exports.default();
  const navigator = findTabs(rendered);
  return {
    ...navigator.props,
    nativeStack: navigator.type === Stack,
    edge: rendered.props,
    drawerOpened: () => drawerOpened,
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

test('iPhone section roots open the drawer only after a rightward swipe from the left edge', () => {
  const phone = mountTabs('ios', { width: 390 });
  const startAt = pageX => phone.edge.onStartShouldSetPanResponderCapture({ nativeEvent: { touches: [{ pageX }] } });
  const drag = (dx, dy) => phone.edge.onMoveShouldSetPanResponderCapture({}, { dx, dy, numberActiveTouches: 1 });
  startAt(75);
  assert.equal(drag(80, 2), false);
  startAt(12);
  assert.equal(drag(24, 70), false);
  assert.equal(drag(-55, 0), false);
  assert.equal(drag(25, 2), true);
  phone.edge.onPanResponderRelease({}, { dx: 22, dy: 1 });
  assert.equal(phone.drawerOpened(), false);
  phone.edge.onPanResponderRelease({}, { dx: 62, dy: 8 });
  assert.equal(phone.drawerOpened(), true);

  for (const [platform, input] of [
    ['android', { width: 390 }], ['web', { width: 390 }], ['ios', { width: 1024 }],
    ['ios', { width: 390, pathname: '/dashboard/temperature', index: 0 }],
    ['ios', { width: 390, pathname: '/settings', index: 1 }],
    ['ios', { width: 390, pathname: '/settings', params: { section: 'account' } }],
  ]) assert.equal(mountTabs(platform, input).edge.onMoveShouldSetPanResponderCapture, undefined);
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

test('desktop and mobile navigation share primary order and keep secondary routes under Marketplace', () => {
  const features = { aiTools: { enabled: true }, inventory: { enabled: true } };
  const expected = ['Dashboard', 'AI Tools', 'Plant Logs', 'Marketplace', 'Settings'];
  assert.deepEqual(getPrimaryNavigation('farmer', features).map(item => item.name), expected);
  assert.deepEqual(getPrimaryNavigation('admin').map(item => item.name), expected);
  assert.deepEqual(getPrimaryNavigation('customer').map(item => item.name), ['Marketplace', 'Settings']);
  assert.deepEqual(getPrimaryNavigation('farmer', { aiTools: { enabled: false } }).map(item => item.name), ['Dashboard', 'Plant Logs', 'Marketplace', 'Settings']);

  const items = getPrimaryNavigation('admin');
  for (const path of ['/market/listing-id', '/inventory/edit', '/orders/order-id']) {
    assert.equal(items.find(item => isPrimaryDestinationActive(item, path)).name, 'Marketplace');
  }
  assert.equal(items.find(item => isPrimaryDestinationActive(item, '/ai/disease')).name, 'AI Tools');
  assert.equal(items.find(item => isPrimaryDestinationActive(item, '/plant-photo')).name, 'Plant Logs');
  assert.equal(items.find(item => isPrimaryDestinationActive(item, '/plant-log')).name, 'Plant Logs');
  assert.equal(items.find(item => isPrimaryDestinationActive(item, '/plant-start')).name, 'Plant Logs');
  assert.equal(canOpenMarketInventory('farmer', features), true);
  assert.equal(canOpenMarketInventory('customer', features), false);
  assert.equal(canOpenMarketInventory('farmer', { inventory: { enabled: false } }), false);
  assert.equal(canOpenMarketOrders('customer'), true);
  assert.equal(canOpenMarketOrders('admin'), true);
});
