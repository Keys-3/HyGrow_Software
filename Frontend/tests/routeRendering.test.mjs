import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';
import { SENSOR_METRIC_CONFIG } from '../src/utils/sensorSets.ts';
import { getPlantTargets } from '../src/utils/plantThresholds.ts';
import * as sensorPreferences from '../src/utils/sensorPreferences.ts';
import * as dashboardTelemetry from '../src/utils/dashboardTelemetry.ts';
import * as dashboardLayout from '../src/utils/dashboardLayout.ts';
import { getDesktopSidebarMetrics } from '../src/utils/appNavigation.ts';
import { leafScanGuidance } from '../src/utils/leafScanGuidance.js';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const noop = () => {};
const jsx = (type, props) => ({ type, ...props });
const theme = new Proxy({ isDarkMode: false, adapt: (_dark, light) => light }, { get: (object, key) => object[key] ?? '#232323' });
const scale = new Proxy({}, { get: () => 16 });
const native = new Proxy({
  StyleSheet: { create: styles => styles },
  Platform: { OS: 'web', select: platforms => platforms.web ?? platforms.default },
  useWindowDimensions: () => ({ width: 1280, height: 800, fontScale: 1 }),
}, { get: (object, key) => object[key] ?? key });

function collect(element, matches) {
  if (!element || typeof element !== 'object') return [];
  if (Array.isArray(element)) return element.flatMap(child => collect(child, matches));
  return [...(matches(element) ? [element] : []), ...collect(element.children, matches)];
}

function loadRoute(file, mocks, exportName = 'default', globals = {}) {
  const source = readFileSync(new URL(`../app/${file}`, import.meta.url), 'utf8');
  const output = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText;
  let id = 0;
  const modules = {
    '../store/bluetoothMode': { useBluetoothMode: Object.assign(select => select({ phase: 'idle' }),
      { getState: () => ({ phase: 'idle' }) }), disconnectBluetooth: noop },
    react: { useMemo: callback => callback(), useState: value => [value, noop], useEffect: noop,
      useRef: current => ({ current }), useId: () => 'test-id-' + ++id },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': native,
    ...mocks,
  };
  const exports = {};
  vm.runInNewContext(output, { exports, AbortController, require: name => modules[name] ?? {}, ...globals });
  return exports[exportName];
}

test('native startup shows a dashboard skeleton and preserves recovery and home routing', () => {
  for (const OS of ['ios', 'android']) {
    const retry = () => {};
    const session = { authInitialized: false, isAuthenticated: false, authRestoreError: null, retryAuthRestore: retry, user: null };
    const Index = loadRoute('index.js', {
      'react-native': { Platform: { OS } },
      'expo-router': { Redirect: 'Redirect' },
      '../src/components/DashboardLoadingSkeleton': { DashboardLoadingSkeleton: 'DashboardLoadingSkeleton' },
      '../src/components/SessionRestoreNotice': { SessionRestoreNotice: 'SessionRestoreNotice' },
      '../src/hooks/useAuth': {
        __esModule: true,
        default: () => session,
        signedInHomePath: role => role === 'customer' ? '/(tabs)/market' : '/(tabs)/dashboard',
      },
      './home': { __esModule: true, default: 'HomeScreen' },
    });

    assert.deepEqual(Index(), { type: 'DashboardLoadingSkeleton', withHeader: true });
    session.authRestoreError = 'Try again.';
    assert.deepEqual(Index(), { type: 'SessionRestoreNotice', error: 'Try again.', retry });
    session.authInitialized = true;
    assert.deepEqual(Index(), { type: 'Redirect', href: '/welcome' });
    session.isAuthenticated = true;
    session.user = { role: 'farmer' };
    assert.deepEqual(Index(), { type: 'Redirect', href: '/(tabs)/dashboard' });
    session.user = { role: 'customer' };
    assert.deepEqual(Index(), { type: 'Redirect', href: '/(tabs)/market' });
  }
});

test('web startup keeps the landing page available before and after session restoration', () => {
  const session = { authInitialized: false, isAuthenticated: false, user: null };
  const Index = loadRoute('index.js', {
    '../src/hooks/useAuth': { __esModule: true, default: () => session },
    './home': { __esModule: true, default: 'HomeScreen' },
  });
  assert.deepEqual(Index(), { type: 'HomeScreen' });
  Object.assign(session, { authInitialized: true, isAuthenticated: true, user: { role: 'farmer' } });
  assert.deepEqual(Index(), { type: 'HomeScreen' });
});

test('welcome links stay on the correct platform and return a signed-in user to their account', () => {
  const platform = { OS: 'web' };
  const session = { authInitialized: true, isAuthenticated: false, user: null };
  const Welcome = loadRoute('welcome.js', {
    'react-native': { Platform: platform },
    'expo-router': { Redirect: 'Redirect' },
    '../src/hooks/useAuth': {
      __esModule: true,
      default: () => session,
      signedInHomePath: role => role === 'customer' ? '/market' : '/dashboard',
    },
  });
  assert.deepEqual(Welcome(), { type: 'Redirect', href: '/' });
  for (const os of ['ios', 'android']) {
    platform.OS = os;
    session.authInitialized = false;
    assert.deepEqual(Welcome(), { type: 'Redirect', href: '/' });
    session.authInitialized = true;
    assert.equal(Welcome().type.name, 'WelcomeScreen');
    Object.assign(session, { isAuthenticated: true, user: { role: 'customer' } });
    assert.deepEqual(Welcome(), { type: 'Redirect', href: '/market' });
    Object.assign(session, { isAuthenticated: false, user: null });
  }
});

test('Settings opens focused sections, shows the installed version, and hides manual device assignments', () => {
  const user = { id: 'local-test-farmer', role: 'farmer', name: 'Test farmer', hasPassword: true };
  const set = { id: 'saved-set', name: 'Verified test sensor set', crop: 'Lettuce', deviceId: 'test-board' };
  const state = { user, sensorSets: [set], activeSensorSetId: set.id };
  const store = Object.assign(selector => selector(state), { getState: () => state });
  let section;
  let width = 390;
  const platform = { ...native.Platform };
  const navigation = [];
  const Settings = loadRoute('(tabs)/settings.js', {
    react: {
      useMemo: callback => callback(), useEffect: noop, useId: () => 'settings-id',
      useState: value => [value, noop],
    },
    'react-native': { ...native, Platform: platform, useWindowDimensions: () => ({ width, height: 800, fontScale: 1 }) },
    'expo-router': { useRouter: () => ({ push: path => navigation.push(path), replace: path => navigation.push(path) }),
      useLocalSearchParams: () => ({ section }) },
    'expo-application': { nativeApplicationVersion: '2.3.4' },
    '../../app.json': { __esModule: true, default: { expo: { version: '3.4.5' } } },
    '../../src/store/useAppStore': { __esModule: true, default: store },
    '../../src/store/deviceDirectory': { useDeviceDirectory: select => select({ uid: user.id, devices: [], confirmed: true }) },
    '../../src/components/SettingsLayout': { SettingsPage: 'SettingsPage', SettingsRow: 'SettingsRow', SettingsCard: 'SettingsCard', SettingsGroup: 'SettingsGroup' },
    '../../src/components/PressableScale': { default: 'PressableScale', __esModule: true },
    '../../src/utils/touchFeedback': { playSelectionHaptic: noop },
    '../../src/theme/theme': { useThemeColors: () => theme, borderRadius: scale, spacing: scale, typography: {} },
    '../../src/hooks/useAuth': { __esModule: true, default: () => ({ user }) },
    '../../src/hooks/useGoogleAccount': { useGoogleAccount: () => ({ hasPassword: true }) },
    '../../src/hooks/useSensorData': { __esModule: true, default: () => ({}) },
    '../../src/utils/deviceAssignment': { resolveSensorDeviceId: () => set.deviceId },
    '../../src/utils/sensorPreferences': sensorPreferences,
    '../../src/components/transitions/ScreenTransitionProvider': { useNavigationTransition: () => noop },
    '../../src/utils/plantThresholds': { getPlantTargets },
    '../../src/utils/sensorSets': { SENSOR_METRIC_CONFIG },
  });
  const overview = Settings();
  assert.equal(collect(overview, node => node.testID === 'settings-sign-out').length, 1);
  collect(overview, node => node.testID === 'open-manage-devices')[0].onPress();
  collect(overview, node => node.title === 'Sign-in and security')[0].onPress();
  assert.equal(navigation[0], '/manage-devices');
  assert.equal(navigation[1].pathname, '/settings');
  assert.equal(navigation[1].params.section, 'security');
  assert.doesNotMatch(JSON.stringify(overview), /Verified test sensor set|Enter the Firebase device ID|Request account deletion/);

  section = 'account';
  assert.match(JSON.stringify(Settings()), /local-test-farmer/);
  assert.deepEqual(collect(Settings(), node => node.title === 'Change password' || node.testID === 'open-manage-devices'), []);
  assert.doesNotMatch(JSON.stringify(Settings()), /Edit Profile Information/);

  section = 'support';
  const releaseRow = () => collect(Settings(), node => node.title === 'Software version')[0];
  assert.equal(releaseRow().description, '3.4.5');
  platform.OS = 'android';
  assert.equal(releaseRow().description, '2.3.4');
  platform.OS = 'web';

  section = 'legacy-devices';
  const empty = JSON.stringify(Settings());
  assert.match(empty, /No paired devices/);
  assert.doesNotMatch(empty, /Previous device assignments|Previous device settings|Verified test sensor set|Enter the Firebase device ID/);

  width = 1440;
  section = undefined;
  const desktop = Settings();
  assert.equal(collect(desktop, node => node.testID === 'settings-sign-out').length, 1);
  const desktopOverview = collect(desktop, node => node.testID === 'settings-desktop-overview')[0];
  assert.ok(desktopOverview);
  assert.equal(collect(desktop, node => node.testID === 'account-details').length, 0);
  collect(desktopOverview, node => node.testID === 'open-manage-devices')[0].onPress();
  assert.equal(navigation.at(-1), '/manage-devices');
  collect(desktopOverview, node => node.accessibilityLabel === 'Account')[0].onPress();
  assert.equal(navigation.at(-1).params.section, 'account');

  section = 'account';
  const desktopAccount = Settings();
  const accountPage = collect(desktopAccount, node => node.testID === 'settings-page')[0];
  assert.equal(accountPage.title, 'Account');
  assert.ok(collect(desktopAccount, node => node.testID === 'account-details').length);
  assert.equal(collect(desktopAccount, node => node.testID === 'profile-sign-out').length, 0);
  assert.equal(collect(desktopAccount, node => node.testID === 'settings-section-nav').length, 0);
  assert.equal(collect(desktopAccount, node => node.testID === 'settings-desktop-overview').length, 0);
  accountPage.onBack();
  assert.equal(navigation.at(-1), '/settings');

  section = 'security';
  const security = Settings();
  assert.equal(collect(security, node => node.testID === 'settings-sign-out' || node.title === 'Sign out').length, 0);
  assert.equal(collect(security, node => node.testID === 'settings-page')[0].title, 'Sign-in and security');
  assert.match(JSON.stringify(security), /Change password/);
  assert.equal(collect(security, node => node.testID === 'account-details').length, 0);

  section = 'notifications';
  assert.equal(collect(Settings(), node => node.testID === 'settings-page')[0].keyboardAware, true);

  section = 'permissions';
  const permissions = Settings();
  assert.equal(collect(permissions, node => node.testID === 'settings-page')[0].title, 'Permissions');
  assert.equal(collect(permissions, node => node.testID === 'settings-section-nav').length, 0);
  assert.equal(collect(permissions, node => node.title === 'Notifications').length, 1);

  for (user.role of ['farmer', 'admin', 'customer']) {
    for (width of [320, 390, 1440]) {
      section = undefined;
      const overview = Settings();
      assert.equal(overview.title, 'Settings');
      assert.ok(!overview.actions);
      assert.equal(collect(overview, node => node.testID === 'settings-sign-out').length, 1);
      assert.equal(collect(overview, node => node.title === 'Payout account').length, user.role === 'farmer' ? 1 : 0);
      assert.equal(collect(overview, node => node.title === 'Payment methods').length, user.role === 'customer' ? 1 : 0);
      section = 'account';
      const account = Settings();
      assert.equal(collect(account.actions, node => node.children === 'Edit profile').length, 1);
      const profile = collect(account, node => node.testID === 'account-details')[0];
      assert.equal(collect(profile, node => node.children === 'Edit profile').length, 0);
      assert.equal(collect(profile, node => node.children === 'Sign out').length, 0);
    }
  }
  user.role = 'customer';
  for (width of [390, 1440]) {
    section = undefined;
    const customer = Settings();
    assert.equal(customer.title, 'Settings');
    const overviewId = width < 1024 ? 'settings-overview' : 'settings-desktop-overview';
    assert.equal(collect(customer, node => node.testID === overviewId).length, 1);
    assert.equal(collect(customer, node => node.testID === 'settings-sign-out').length, 1);
    assert.deepEqual(collect(customer, node => node.type === 'SettingsRow').map(row => row.title),
      ['Delivery addresses', 'Payment methods', 'Sign-in and security', 'Permissions', 'App and support']);
    for (const [destination, label] of [['account', 'Account'], ['addresses', 'Delivery addresses'], ['payments', 'Payment methods'], ['security', 'Sign-in and security']]) {
      collect(customer, node => node.accessibilityLabel === label || node.title === label)[0].onPress();
      section = navigation.at(-1).params.section;
      assert.equal(section, destination);
      const details = Settings();
      assert.equal(details.title, label);
      assert.equal(collect(details, node => node.title === 'Account settings' || node.title === 'Address and location').length, 0);
      details.onBack();
      assert.equal(navigation.at(-1), '/settings');
    }
    section = 'sensors';
    assert.equal(Settings().title, 'Settings');
  }
});

test('Market header keeps one working search and the shop link on every shopping page', () => {
  let pathname, width;
  const defaults = { query: '', category: '', deal: '', sort: 0 };
  const visits = [];
  const cart = { items: [], filters: {}, filter: changes => Object.assign(cart.filters, changes) };
  const Header = loadRoute('../src/components/MarketNavigation.tsx', {
    'react-native': { ...native, Animated: { Value: class {} }, useWindowDimensions: () => ({ width, fontScale: 1 }) },
    'react-native-reanimated': { useReducedMotion: () => true },
    'expo-router': { usePathname: () => pathname },
    './MarketCart': { useMarketCart: () => cart },
    './transitions/ThemeTransition': { useThemeSwitch: () => noop },
    './transitions/ScreenTransitionProvider': { useNavigationTransition: () => href => visits.push(href) },
    '../theme/theme': { useThemeColors: () => theme },
    '../utils/marketShop': { defaultSearch: defaults },
  }, 'MarketNavigation');
  for (width of [390, 980, 1440]) {
    for (pathname of ['/market', '/orders', '/orders/123', '/market/cart', '/settings', '/market/profile', '/market/123']) {
      const header = Header({ signedIn: pathname !== '/market/profile' });
      const search = collect(header, node => node.type?.name === 'ProduceSearch');
      assert.equal(search.length, 1);
      const input = collect(search[0].type(), node => node.accessibilityLabel === 'Search produce or grower')[0];
      cart.filters.category = 'Fruit';
      input.onChangeText(' Kale ');
      input.onSubmitEditing();
      assert.equal(visits.at(-1), '/market');
      assert.equal(cart.filters.query, 'Kale');
      assert.equal(cart.filters.category, pathname === '/market' ? 'Fruit' : '');
      const logo = collect(header, node => node.accessibilityLabel === 'HyGrow Market')[0];
      assert.equal(logo.href, '/market');
      logo.onPress({ preventDefault: noop });
      assert.deepEqual(cart.filters, defaults);
      assert.equal(visits.at(-1), '/market');
    }
  }
});

test('Manage devices opens a board page and forwards old calibration links', () => {
  const navigation = [];
  let params = {};
  const Manage = loadRoute('(tabs)/manage-devices.js', {
    'expo-router': {
      Redirect: 'Redirect', useLocalSearchParams: () => params,
      useRouter: () => ({ push: value => navigation.push(value) }),
    },
    '../../src/components/layout/PageScrollView': { PageScrollView: 'PageScrollView' },
    '../../src/components/ManagedDevicesPanel': { ManagedDevicesPanel: 'ManagedDevicesPanel' },
  });
  const page = Manage();
  assert.equal(page.testID, 'manage-devices-page');
  page.children.onOpenDevice('paired-board');
  assert.equal(navigation[0].pathname, '/manage-devices/[deviceId]');
  assert.equal(navigation[0].params.deviceId, 'paired-board');
  params = { calibrationDeviceId: 'paired-board' };
  assert.equal(Manage().href.params.view, 'calibration');

  params = { deviceId: 'paired-board', view: 'calibration' };
  const Detail = loadRoute('(tabs)/manage-devices/[deviceId].js', {
    'expo-router': { useLocalSearchParams: () => params,
      useRouter: () => ({ canGoBack: () => false, replace: href => navigation.push(href) }) },
    '../../../src/components/layout/PageScrollView': { PageScrollView: 'PageScrollView' },
    '../../../src/components/ManagedDevicesPanel': { ManagedDevicesPanel: 'ManagedDevicesPanel' },
    '../../../src/components/transitions/ScreenTransitionProvider': {
      useOpenDeviceScreen: () => (pathname, deviceId) => navigation.push({ pathname, params: { deviceId } }),
    },
  });
  const detail = Detail();
  assert.equal(detail.testID, 'manage-device-page');
  assert.equal(detail.children.initialView, 'calibration');
  detail.children.onOpenCrop('paired-board');
  assert.equal(navigation[1].pathname, '/plant-log');
  assert.equal(navigation[1].params.deviceId, 'paired-board');

  params = { deviceId: 'paired-board', view: 'firmware', returnTo: 'dashboard' };
  const firmware = Detail().children;
  assert.equal(firmware.initialView, 'firmware');
  assert.equal(firmware.initialBackLabel, 'Dashboard');
  firmware.onBack();
  assert.equal(navigation.at(-1), '/dashboard');
});

test('device navigation keeps the current threshold screen and replaces it for a different board', () => {
  const navigation = [];
  let path = '/device-thresholds';
  const useOpenDeviceScreen = loadRoute('../src/components/transitions/ScreenTransitionProvider.tsx', {
    react: { createContext: () => ({}) },
    'react-native': { Platform: { OS: 'android' } },
    'expo-router': {
      usePathname: () => path, useGlobalSearchParams: () => ({ deviceId: 'board-1' }),
      useRouter: () => ({ push: href => navigation.push(['push', href]), replace: href => navigation.push(['replace', href]) }),
    },
  }, 'useOpenDeviceScreen');
  useOpenDeviceScreen()('/device-thresholds', 'board-1');
  assert.deepEqual(navigation, []);
  useOpenDeviceScreen()('/device-thresholds', 'board-2');
  assert.equal(navigation[0][0], 'replace');
  assert.equal(navigation[0][1].params.deviceId, 'board-2');
  path = '/manage-devices';
  useOpenDeviceScreen()('/plant-log', 'board-2');
  assert.equal(navigation[1][0], 'push');
  assert.equal(navigation[1][1].pathname, '/plant-log');
});

function mountDisease(OS, dimensions, focused = true, report = null) {
  let cursor = 0;
  const states = [];
  if (report) {
    states[3] = { uri: 'data:image/png;base64,fixture' };
    states[4] = { status: 'success', result: report };
  }
  const Disease = loadRoute('(tabs)/ai/disease.js', {
    react: { useMemo: callback => callback(), useRef: current => ({ current }), useEffect: noop,
      useState: initial => {
        const index = cursor++;
        if (!(index in states)) states[index] = initial === 'loading' ? 'ready' : initial;
        return [states[index], next => { states[index] = typeof next === 'function' ? next(states[index]) : next; }];
      } },
    'react-native': { ...native, Platform: { OS, select: options => options[OS] }, useWindowDimensions: () => dimensions },
    'expo-router': { useRouter: () => ({}), useIsFocused: () => focused },
    '../../../src/components/ai/DiseaseCamera': { __esModule: true, default: 'DiseaseCamera' },
    '../../../src/utils/leafScanGuidance': { leafScanGuidance },
    '../../../src/store/useAppStore': { __esModule: true, default: select => select({ user: { id: 'owner' } }) },
    '../../../src/components/AccountWorkspace': { useAccountWorkspace: () => null },
    '../../../src/hooks/useWorkspaceDevices': { useWorkspaceDevices: () => ({ directory: { uid: 'owner', activeDeviceId: 'wrong', devices: [
      { deviceId: 'wrong', name: 'Methi board', activeCrop: 'Fenugreek (Methi)' },
      { deviceId: 'correct', name: 'Tomato board', activeCrop: 'Tomato (Tamatar)' },
    ] } }) },
    '../../../src/theme/theme': { useThemeColors: () => theme, typography: {}, spacing: scale, borderRadius: scale },
  });
  return () => { cursor = 0; return Disease(); };
}

test('the disease camera fills its screen, starts on focus and keeps three controls visible', () => {
  const render = mountDisease('android', { width: 390, height: 844 });
  for (const expected of ['auto', 'on', 'off', 'auto']) {
    const screen = render();
    assert.equal(screen.style.flex, 1);
    assert.equal(collect(screen, node => node.testID === 'disease-photo-frame')[0].style.flex, 1);
    const [camera] = collect(screen, node => node.type === 'DiseaseCamera');
    assert.equal(camera.visible, true);
    assert.equal(camera.flash, expected);
    const controls = collect(screen, node => node.testID === 'disease-photo-actions')[0].children;
    assert.deepEqual(Array.from(controls, node => node.accessibilityLabel), ['Flash ' + expected, 'Take photo', 'Select from gallery']);
    assert.equal(controls[1].disabled, true);
    assert.equal(controls[2].disabled, false);
    controls[0].onPress();
    assert.doesNotMatch(JSON.stringify(screen), /Photo tips|Close camera/);
  }

  const wide = mountDisease('ios', { width: 1194, height: 834 })();
  const aside = collect(wide, node => node.testID === 'disease-side-column')[0];
  assert.equal(collect(aside, node => node.testID === 'disease-photo-guide').length, 1);
  assert.equal(collect(aside, node => node.testID === 'disease-crop-selection').length, 1);
  const web = mountDisease('web', { width: 1440, height: 900 }, false)();
  assert.equal(collect(web, node => node.type === 'DiseaseCamera')[0].visible, false);
  assert.equal(collect(web, node => node.accessibilityLabel === 'Flash unavailable')[0].disabled, true);
});

test('the device dialog disables unsupported crops and reveals manual crops only on request', () => {
  const render = mountDisease('ios', { width: 390, height: 844 });
  let screen = render();
  assert.match(JSON.stringify(screen), /SELECT/);
  assert.doesNotMatch(JSON.stringify(screen), /Potato \(Aloo\)/);
  collect(screen, node => node.testID === 'disease-crop-selection')[0].onPress();
  screen = render();
  const [dialog] = collect(screen, node => node.testID === 'disease-device-dialog');
  assert.equal(collect(dialog, node => node.accessibilityLabel?.startsWith('Methi board'))[0].disabled, true);
  assert.equal(collect(dialog, node => node.accessibilityLabel?.startsWith('Tomato board'))[0].disabled, false);
  collect(dialog, node => node.onPress && JSON.stringify(node.children).includes('Select supported crops'))[0].onPress();
  screen = render();
  const [crops] = collect(screen, node => node.testID === 'disease-device-dialog');
  assert.equal(crops.title, 'Supported crops');
  collect(crops, node => node.onPress && JSON.stringify(node.children).includes('Potato (Aloo)'))[0].onPress();
  screen = render();
  assert.equal(collect(screen, node => node.testID === 'disease-device-dialog').length, 0);
  assert.equal(collect(screen, node => node.accessibilityLabel === 'Take photo')[0].disabled, false);
  assert.equal(collect(screen, node => node.type === 'DiseaseCamera')[0].visible, true);
});

test('a completed disease scan opens a full-page report with a readable next steps section', () => {
  for (const width of [390, 1440]) {
    const render = mountDisease('web', { width, height: 900, fontScale: 1 }, true, {
      disease: 'Tomato_Early_blight', confidence: 0.82, recommendations: ['Inspect nearby plants.'],
    });
    const page = render();
    assert.equal(page.testID, 'disease-result-page');
    const [summary] = collect(page, node => node.type?.name === 'AnalysisResult');
    const report = summary.type(summary);
    const output = JSON.stringify(report);
    assert.match(output, /Model confidence.*82\.0%/);
    assert.match(output, /brown spots with rings/);
    assert.match(output, /Inspect nearby plants/);
  }
});

test('yield puts the estimate and device picker in a wide side column and keeps the CTA above readings on phones', () => {
  for (const dimensions of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    let report;
    let stateIndex = 0;
    const Yield = loadRoute('(tabs)/ai/yield.js', {
      react: { useRef: current => ({ current }), useEffect: noop,
        useState: initial => [stateIndex++ === 3 && report ? report : initial, noop] },
      'react-native': { ...native, useWindowDimensions: () => dimensions },
      'expo-router': { useRouter: () => ({}), useIsFocused: () => false },
      '../../../src/store/useAppStore': { __esModule: true, default: select => select({ user: { id: 'owner' } }) },
      '../../../src/components/AccountWorkspace': { useAccountWorkspace: () => null },
      '../../../src/hooks/useWorkspaceTelemetry': { useWorkspaceTelemetry: () => ({}) },
      '../../../src/store/deviceDirectory': { managedSetId: id => id },
      '../../../src/hooks/useWorkspaceDevices': { useWorkspaceDevices: () => ({ directory: { uid: 'owner', devices: [
        { deviceId: 'board', name: 'Grow room', activeCrop: 'Fenugreek (Methi)' },
      ] } }) },
      '../../../src/hooks/useSensorData': { __esModule: true, default: () => ({}) },
      '../../../src/services/growthPrediction': { GROWTH_SENSOR_FIELDS: [] },
      '../../../src/utils/yieldInputs': { buildYieldReadings: () => ({ values: {}, sources: {} }) },
      '../../../src/theme/theme': { useThemeColors: () => theme, typography: {}, spacing: scale, borderRadius: scale },
    });
    const screen = Yield();
    const [estimate] = collect(screen, node => node.type?.name === 'YieldEstimate');
    stateIndex = 0;
    const workspace = estimate.type(estimate);
    if (dimensions.width > 1000) {
      const [aside] = collect(workspace, node => node.testID === 'yield-side-column');
      assert.deepEqual(Array.from(aside.children, item => item.testID), ['yield-estimate-card', 'yield-device-card']);
    } else {
      assert.equal(collect(screen, node => node.testID === 'yield-device-trigger').length, 1);
      const [body] = collect(workspace, node => node.testID === 'yield-workspace');
      assert.deepEqual(Array.from(body.children.children, item => item.testID), ['yield-estimate-card', 'yield-readings-card']);
    }
    stateIndex = 0;
    report = { harvestTime: '18 days', growthStatus: 'Steady growth', assumed: 1,
      recommendations: ['Check current readings.'], inputs: [{ key: 'ph', label: 'pH', value: 6, source: 'Crop reference' }] };
    const estimateWithReport = estimate.type(estimate);
    const [result] = collect(estimateWithReport, node => node.testID === 'yield-estimate-result');
    assert.match(JSON.stringify(result), /18 days.*Steady growth.*Readings used.*Crop reference.*Check current readings/);
    assert.equal(collect(estimateWithReport, node => node.testID === 'yield-side-column')
      .flatMap(aside => collect(aside, node => node.testID === 'yield-estimate-result')).length, 0);
  }
});

test('Ask HyGrow measures the native route origin for iOS keyboard avoidance', () => {
  let keyboardOffset = null;
  let workspace = null;
  let askStateIndex = 0;
  const opened = [];
  const Ask = loadRoute('(tabs)/ai/ask.js', {
    react: { useMemo: callback => callback(), useCallback: callback => callback, useEffect: noop,
      useRef: current => ({ current }), useState: value => askStateIndex++ === 11
        ? [keyboardOffset, next => { keyboardOffset = next; }] : [value, noop] },
    'react-native': { ...native, Platform: { ...native.Platform, OS: 'ios' }, KeyboardAvoidingView: 'KeyboardAvoidingView', Keyboard: { dismiss: noop },
      PanResponder: { create: () => ({ panHandlers: {} }) },
      useWindowDimensions: () => ({ width: 390, height: 844 }) },
    'expo-router': { useRouter: () => ({}), useLocalSearchParams: () => ({}), useIsFocused: () => true },
    'react-native-reanimated': { useReducedMotion: () => true },
    '../../../src/store/useAppStore': { __esModule: true, default: select => select({ user: { id: 'farmer' } }) },
    '../../../src/hooks/useWorkspaceDevices': { useWorkspaceDevices: () => ({ directory: { devices: [] } }) },
    '../../../src/components/AccountWorkspace': { useAccountWorkspace: () => workspace },
    '../../../src/hooks/useAskHyGrow': { useAskHyGrow: () => ({
      messages: [], suggestions: [], conversations: [{ id: 'fixture-thread', title: 'Saved conversation' }],
      open: id => opened.push(id),
    }) },
    '../../../src/theme/theme': { useThemeColors: () => theme, typography: {}, spacing: scale, borderRadius: scale },
  });
  const renderAsk = () => { askStateIndex = 0; return Ask(); };
  const [frame] = collect(renderAsk(), node => node.testID === 'ask-hygrow-keyboard-frame');
  frame.ref.current = { measureInWindow: callback => callback(0, 102, 390, 708) };
  frame.onLayout();
  const [keyboardView] = collect(renderAsk(), node => node.type === 'KeyboardAvoidingView');
  assert.equal(keyboardView.behavior, 'padding');
  assert.equal(keyboardView.keyboardVerticalOffset, 102);
  assert.ok(collect(keyboardView, node => node.testID === 'ask-hygrow-composer').length);
  workspace = { account: { id: 'selected-farmer' }, actorId: 'administrator' };
  const [savedChat] = collect(renderAsk(), node => node.accessibilityState && Object.hasOwn(node.accessibilityState, 'selected'));
  savedChat.onPress();
  assert.deepEqual(opened, ['fixture-thread']);
});

test('iOS notification settings allow the scroll view to reveal an active verification input', () => {
  const platform = { ...native.Platform, OS: 'ios' };
  const SettingsPage = loadRoute('../src/components/SettingsLayout.js', {
    'react-native': { ...native, Platform: platform },
    './layout/PageScrollView': { PageScrollView: 'PageScrollView' },
    '../theme/theme': { useThemeColors: () => theme, typography: {}, spacing: scale, borderRadius: scale },
  }, 'SettingsPage');
  assert.equal(SettingsPage({ keyboardAware: true }).automaticallyAdjustKeyboardInsets, true);
  platform.OS = 'android';
  assert.equal(SettingsPage({ keyboardAware: true }).automaticallyAdjustKeyboardInsets, false);
});

test('Manage devices identifies a verified Bluetooth board even when Wi-Fi is offline', () => {
  const device = { deviceId: 'board-a', name: 'Fixture board', ownershipEpoch: 2 };
  const directory = { uid: 'farmer', activeDeviceId: device.deviceId, devices: [device], confirmed: true };
  const user = { id: 'farmer', role: 'farmer' };
  const connected = { uid: directory.uid, deviceId: device.deviceId, ownershipEpoch: 2, phase: 'connected' };
  let link = connected;
  const Panel = loadRoute('../src/components/ManagedDevicesPanel.tsx', {
    'expo-router': { useIsFocused: () => true },
    '../theme/theme': { useThemeColors: () => theme, borderRadius: scale, spacing: scale, typography: {} },
    '../services/deviceTransport': { isDeviceTransportAvailable: () => false, isWebDoctorAvailable: () => false },
    '../store/deviceDirectory': { useDeviceDirectory: select => select ? select(directory) : directory, managedSetId: id => 'device:' + id },
    '../store/useAppStore': { __esModule: true, default: select => select({ user, connectionMode: 'auto' }) },
    '../store/bluetoothMode': { useBluetoothMode: select => select(link) },
    '../services/ownedLocalWeb': { browserLanError: () => null },
    '../hooks/useSensorData': { __esModule: true, default: () => ({ localAvailable: false, cloudAvailable: false }) },
    '../hooks/useOwnedDevicePresence': { useOwnedDevicePresence: () => () => 'offline' },
  }, 'ManagedDevicesPanel');
  for (const props of [{}, { deviceId: device.deviceId }]) {
    const panel = Panel(props);
    const status = collect(panel, node => node.type?.name === 'PairedDeviceStatus' || node.status?.type?.name === 'PairedDeviceStatus')[0];
    const row = status.status ?? status;
    link = connected;
    assert.equal(row.type(row).children, 'Pairing · Bluetooth');
    for (const change of [{ phase: 'connecting' }, { phase: 'error' }, { uid: 'other' }, { deviceId: 'board-b' }, { ownershipEpoch: 3 }]) {
      link = { ...connected, ...change };
      assert.equal(row.type(row).status, 'offline');
    }
  }
});

test('calibration opens the verified board page separately and keeps native calibration in the app', async () => {
  const device = { deviceId: 'esp32-12345678f6e8', name: 'Fixture board', ownershipEpoch: 2 };
  const directory = () => ({ uid: 'farmer', devices: [device], confirmed: true });
  directory.getState = directory;
  const appStore = select => select(appStore.getState());
  appStore.getState = () => ({ user: { id: 'farmer' }, connectionMode: 'auto' });
  const hostname = 'hygrow-f6e8.local';

  for (const OS of ['web', 'ios', 'android']) {
    const slots = [];
    const opened = [];
    const tab = { opener: {}, location: { replace: url => opened.push(url) } };
    let blocked = false;
    let slot = 0;
    const Panel = loadRoute('../src/components/ManagedDevicesPanel.tsx', {
      react: {
        useState(initial) {
          const index = slot++;
          if (!(index in slots)) slots[index] = initial;
          return [slots[index], value => { slots[index] = typeof value === 'function' ? value(slots[index]) : value; }];
        },
        useRef: current => ({ current }),
        useEffect: effect => { effect(); },
      },
      'react-native': { ...native, Platform: { OS }, Keyboard: { dismiss: noop }, Linking: { openURL: url => opened.push(url) } },
      'expo-router': { useIsFocused: () => true },
      'expo-web-browser': { openBrowserAsync: async url => opened.push(url) },
      '../theme/theme': { useThemeColors: () => theme, borderRadius: scale, spacing: scale, typography: {} },
      '../services/deviceTransport': { isDeviceTransportAvailable: () => false, isWebDoctorAvailable: () => true,
        cancelPairing: noop, loadDeviceKey: async () => 'fixture-key', readWebDoctorUrl: async () => `http://${hostname}/` },
      '../services/ownedLocalWeb': { boardOrigin: address => `http://${address}`, defaultBoardAddress: () => hostname,
        browserLanError: () => null, discoverOwnedLanStatus: async () => ({ address: hostname }) },
      '../store/deviceDirectory': { useDeviceDirectory: directory },
      '../store/useAppStore': { __esModule: true, default: appStore },
      '../hooks/useOwnedDevicePresence': { useOwnedDevicePresence: () => () => 'online' },
    }, 'ManagedDevicesPanel', { window: { open: () => blocked ? null : tab } });
    function render() {
      slot = 0;
      return Panel({ deviceId: device.deviceId, initialView: 'calibration' });
    }
    const button = label => collect(render(), node => node.label === label);
    for (const [label, anchor] of [['Total dissolved solids (TDS)', 'tds-calibration'], ['Water level', 'water-level-calibration'], ['pH sensor', 'ph-calibration']]) {
      button(label)[0].onPress();
      assert.equal(button('Device access password').length, 0);
      const actionLabel = OS === 'web' ? 'Open calibration' : 'Calibrate in HyGrow';
      const action = button(actionLabel);
      assert.equal(action.length, 1);
      blocked = OS === 'web' && anchor === 'water-level-calibration';
      await action[0].onPress();
      if (blocked) button(actionLabel)[0].onPress();
      assert.equal(opened.at(-1), `http://${hostname}/#${anchor}`);
      button('Back to sensors')[0].onPress();
      assert.equal(button('Open Web Doctor in a new tab').length, 0);
    }
    if (OS === 'web') assert.equal(tab.opener, null);
  }
});

test('native discovery continues across scan windows, stops on navigation and clears cancelled credentials', async () => {
  const slots = [];
  let cursor = 0;
  let mounted = false;
  let focused = true;
  let effects = [];
  const configured = [];
  const nearby = { id: 'ble-fixture', name: 'HyGrow Test' };
  let scan = async () => [nearby];
  const state = { uid: 'farmer', devices: [], loading: false, confirmed: true, error: null };
  const deviceDirectory = () => state;
  deviceDirectory.getState = () => state;
  const Panel = loadRoute('../src/components/ManagedDevicesPanel.tsx', {
    react: {
      useState(initial) {
        const i = cursor++;
        if (!mounted) slots[i] = initial;
        return [slots[i], value => { slots[i] = typeof value === 'function' ? value(slots[i]) : value; }];
      },
      useRef(initial) {
        const i = cursor++;
        if (!mounted) slots[i] = { current: initial };
        return slots[i];
      },
      useEffect(callback, dependencies) {
        const i = cursor++;
        if (!mounted || dependencies.some((value, index) => value !== slots[i][index])) effects.push(callback);
        slots[i] = dependencies;
      },
    },
    'react-native': { ...native, Platform: { OS: 'ios' }, Keyboard: { dismiss: noop },
      useWindowDimensions: () => ({ width: 1194, height: 834, fontScale: 1 }) },
    'expo-router': { useIsFocused: () => focused },
    './PressableScale': { PressableScale: 'PressableScale' },
    './devices/BluetoothScanStatus': { BluetoothScanStatus: 'BluetoothScanStatus' },
    '../theme/theme': { useThemeColors: () => theme, borderRadius: scale, spacing: scale, typography: {} },
    '../services/deviceTransport': {
      isDeviceTransportAvailable: () => true, isWebDoctorAvailable: () => true,
      cancelPairing: noop, supportsPairingSession: () => false, listPairingDevices: (signal, onFound) => scan(signal, onFound), identifyPairingDevice: async () => {},
      getConnectedWifiSsid: async () => 'Home', listWifiNetworks: async () => ['Home', 'Guest'],
      readPairingInfo: async () => ({ deviceId: 'grow-01', ownershipEpoch: 3, hasSavedWifi: true }),
      configureWifi: async (...args) => configured.push(args),
    },
    '../services/ownedDevices': { beginDeviceClaim: async () => ({ pairingKey: 'mock', sealed: {} }) },
    '../services/authHeaders': { captureAuthSession: () => () => true },
    '../store/deviceDirectory': { useDeviceDirectory: deviceDirectory, refreshOwnedDevices: async () => {}, selectManagedDevice: noop },
    '../store/useAppStore': { __esModule: true, default: select => select({ connectionMode: 'auto' }) },
    '../hooks/useOwnedDevicePresence': { useOwnedDevicePresence: () => () => 'checking' },
  }, 'ManagedDevicesPanel', { setTimeout: callback => setTimeout(callback, 0) });
  function render() {
    cursor = 0;
    effects = [];
    const tree = Panel({});
    mounted = true;
    effects.forEach(effect => effect());
    return tree;
  }
  const by = (key, value) => collect(render(), node => node[key] === value)[0];
  let finishScan;
  let scanSignal;
  scan = signal => new Promise(resolve => { scanSignal = signal; finishScan = resolve; });
  render();
  assert.ok(by('type', 'BluetoothScanStatus'));
  assert.equal(collect(render(), node => ['new-devices-card', 'paired-devices-card'].includes(node.testID))[0].testID, 'new-devices-card');
  assert.ok(!by('label', 'Cancel search').disabled);
  by('label', 'Cancel search').onPress();
  assert.ok(scanSignal.aborted);
  finishScan([nearby]);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(by('title', nearby.name), undefined);

  let reportDevice;
  let nextScan;
  let windows = 0;
  const restarted = new Promise(resolve => { nextScan = resolve; });
  scan = (signal, onFound) => new Promise(resolve => {
    scanSignal = signal;
    finishScan = resolve;
    reportDevice = onFound;
    if (++windows === 2) nextScan();
  });
  const selecting = by('label', 'Add device').onPress();
  finishScan([]);
  await restarted;
  assert.ok(!scanSignal.aborted);
  reportDevice(nearby);
  reportDevice(nearby);
  assert.equal(by('type', 'BluetoothScanStatus').found, 1);
  assert.equal(collect(render(), node => node.title === nearby.name).length, 1);
  assert.equal(by('title', nearby.name).disabled, false);
  by('title', nearby.name).onPress();
  assert.ok(scanSignal.aborted);
  finishScan([]);
  await selecting;
  assert.equal(by('type', 'BluetoothScanStatus'), undefined);
  assert.equal(by('testID', 'device-setup-form'), undefined);
  assert.equal(by('title', 'Keep saved Wi-Fi').disabled, false);
  by('title', 'Keep saved Wi-Fi').onPress();
  assert.ok(by('testID', 'device-setup-form'));
  assert.equal(by('label', 'Wi-Fi password'), undefined);
  by('label', 'Device access password').onChange('board-password');
  assert.equal(by('label', 'Pair device').disabled, false);
  by('label', 'Cancel').onPress();
  by('title', 'Connect to a new Wi-Fi network').onPress();
  by('title', 'Home').onPress();
  assert.ok(by('testID', 'device-setup-form'));
  by('label', 'Wi-Fi password').onChange('fixture-password');
  by('label', 'Device access password').onChange('board-password');
  by('label', 'Cancel').onPress();
  assert.equal(by('testID', 'device-setup-form'), undefined);
  by('title', 'Guest').onPress();
  assert.equal(by('label', 'Wi-Fi password').value, '');
  assert.equal(by('label', 'Device access password').value, '');
  by('label', 'Device access password').onChange('board-password');
  assert.equal(by('label', 'Pair device').disabled, false);
  await by('label', 'Pair device').onPress();
  assert.deepEqual(configured[0].slice(3), ['Guest', '', 'board-password', false]);

  focused = false;
  render();
  focused = true;
  render();
  assert.ok(!scanSignal.aborted);
  focused = false;
  render();
  assert.ok(scanSignal.aborted);
  finishScan([]);
});

test('Dashboard has no selected crop or sensor cards before a device is paired', () => {
  const directory = { deviceDirectoryConfirmed: true, loading: false, deviceDirectoryError: null };
  const destinations = [];
  const Dashboard = loadRoute('(tabs)/dashboard/index.js', {
    '../../../src/utils/dashboardTelemetry': dashboardTelemetry,
    '../../../src/utils/dashboardLayout': dashboardLayout,
    '../../../src/utils/appNavigation': { getDesktopSidebarMetrics },
    '../../../src/components/AccountWorkspace': { useAccountWorkspace: () => null },
    'expo-router': { useRouter: () => ({}), useIsFocused: () => true },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ bottom: 0 }) },
    'zustand/react/shallow': { useShallow: select => select },
    '../../../src/store/useAppStore': { __esModule: true, default: select => select({}) },
    '../../../src/hooks/useMultiSensorSets': { useMultiSensorSets: () => ({
      sensorSets: [], activeSetAlerts: [], visibleSensorKeys: [], history: [], ...directory,
    }) },
    '../../../src/components/DashboardDeviceSetup': { DashboardDeviceSetup: 'DashboardDeviceSetup' },
    '../../../src/theme/theme': { useThemeColors: () => theme, borderRadius: scale, spacing: scale, typography: {} },
    '../../../src/components/transitions/ScreenTransitionProvider': { useNavigationTransition: () => noop,
      useOpenDeviceScreen: () => pathname => destinations.push(pathname) },
  });

  const screen = Dashboard();
  const [setup] = collect(screen, node => node.type === 'DashboardDeviceSetup');
  const empty = JSON.stringify(screen);
  setup.onAddDevice();
  assert.deepEqual(destinations, ['/manage-devices']);
  assert.match(empty, /No device paired/);
  assert.doesNotMatch(empty, /dashboard-device-control|dashboard-sensor-grid|Sensor readings/);
  directory.deviceDirectoryConfirmed = false;
  directory.deviceDirectoryError = 'Fixture load failed';
  assert.match(JSON.stringify(Dashboard()), /Retry device list/);
  assert.equal(collect(Dashboard(), node => node.type === 'DashboardDeviceSetup').length, 0);
  directory.deviceDirectoryError = null;
  directory.loading = true;
  assert.equal(collect(Dashboard(), node => node.type === 'DashboardDeviceSetup').length, 0);
});

test('a direct logout waits for account sign-out before leaving the route', async () => {
  const actions = [];
  const auth = { currentUser: null, authStateReady: async () => {
    actions.push('restore');
    auth.currentUser = { uid: 'test-user' };
  } };
  const Logout = loadRoute('logout.js', {
    react: { useState: value => [value, noop], useRef: current => ({ current }), useEffect: callback => callback() },
    '../src/services/coolifyAccount': { getCoolifySessionUid: () => auth.currentUser?.uid },
    '../src/hooks/useAuth': { __esModule: true, default: () => ({ logout: async () => {
      assert.equal(auth.currentUser.uid, 'test-user');
      actions.push('sign out');
      auth.currentUser = null;
    } }) },
    '../src/theme/theme': { useThemeColors: () => theme, borderRadius: scale, spacing: scale },
    'expo-router': { useRouter: () => ({ replace: route => actions.push(route) }) },
  });
  await auth.authStateReady();
  Logout();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(actions, ['restore', 'sign out', '/']);
});

function renderBluetoothSetup({ owner = false, rejectAccess = false, mismatched = false, disconnect } = {}) {
  const slots = [];
  let cursor = 0;
  let mounted = false;
  let effects;
  const cleanup = [];
  const calls = [];
  const info = { deviceId: 'fixture-board', ownershipEpoch: owner ? 9 : 0, resetCounter: 3,
    bleSession: 1, hasSavedWifi: owner, proof: 'test-proof', challenge: 'test-challenge' };
  const uid = 'fixture-account';
  const owned = { deviceId: info.deviceId, ownershipEpoch: info.ownershipEpoch };
  const state = { uid, devices: owner ? [owned] : [] };
  const nearby = [{ ssid: 'Fern', rssi: -60, secure: true }, { ssid: 'Open guest', rssi: -80, secure: false }];
  const session = {
    async scan() { calls.push(['scan']); return nearby; },
    async status() { calls.push(['read']); return { state: 'verified', age: 2000, v: [24, 63, 21, 560, 3000, 6, 50, 1.2] }; },
    async identify() { calls.push(['identify']); },
    async join(ssid, password, saved) {
      calls.push(['join', ssid, password, saved]);
      if (password === 'bad-password') throw Object.assign(new Error('Password refused'), { code: 'wifi_auth' });
    },
    async stop() { calls.push(['stop']); },
  };
  const Panel = loadRoute('../src/components/devices/PairingSessionPanel.tsx', {
    react: {
      useState(initial) {
        const i = cursor++;
        if (!mounted) slots[i] = initial;
        return [slots[i], value => { slots[i] = typeof value === 'function' ? value(slots[i]) : value; }];
      },
      useRef(initial) {
        const i = cursor++;
        if (!mounted) slots[i] = { current: initial };
        return slots[i];
      },
      useEffect(callback, dependencies) {
        const i = cursor++;
        if (!mounted || dependencies.some((value, index) => value !== slots[i][index])) {
          effects.push(() => { cleanup[i]?.(); cleanup[i] = callback(); });
        }
        slots[i] = dependencies;
      },
    },
    'react-native': { ...native, AppState: { currentState: 'active' }, Keyboard: { dismiss: noop } },
    '../../theme/theme': { spacing: scale, typography: {} },
    '../../store/deviceDirectory': { useDeviceDirectory: { getState: () => state } },
    '../../services/authHeaders': { captureAuthSession: user => () => state.uid === user },
    '../../services/ownedDevices': {
      beginDeviceClaim: async proof => {
        calls.push(['claim', proof.bleSession]);
        return { claimId: 'fixture-id', pairingKey: 'claim-key', sealed: 'fixture-envelope' };
      },
      cancelDeviceClaim: async (...args) => calls.push(['release', ...args]),
    },
    '../../services/deviceTransport': {
      readPairingInfo: async () => mismatched ? { ...info, deviceId: 'different' } : info,
      supportsPairingSession: proof => proof.bleSession === 1,
      openPairingSession: async (_id, _info, key, _access, sealed) => {
        calls.push(['verify', key, sealed]);
        if (disconnect) throw Object.assign(new Error('Board disconnected'), { code: disconnect });
        if (rejectAccess) throw Object.assign(new Error('Access denied'), { code: 'admin_password' });
        return session;
      },
    },
  }, 'PairingSessionPanel', { Error, setTimeout: noop, clearTimeout: noop });
  function render() {
    cursor = 0;
    effects = [];
    const tree = Panel({
      uid, info, pairing: { id: 'fixture-ble' }, owner: owner ? owned : undefined, defaultPassword: 'factory-password',
      getOwnerKey: async () => ({ key: 'owner-key', current: () => state.devices.includes(owned) }),
      onFinish: (...args) => calls.push(['finish', ...args]), onCancel: () => calls.push(['cancel']),
      styles: {}, theme,
    });
    mounted = true;
    effects.forEach(effect => effect());
    return tree;
  }
  const by = (key, value) => collect(render(), item => item[key] === value)[0];
  const button = value => by('label', value);
  async function verify() {
    assert.equal(by('testID', 'device-wifi-networks'), undefined);
    assert.equal(button('Verify device').disabled, true);
    button('Device access password').onChange('fixture-password');
    await button('Verify device').onPress();
    render();
    await new Promise(resolve => setImmediate(resolve));
  }
  return { by, button, verify, calls, state, unmount: () => cleanup.forEach(fn => fn?.()) };
}

test('owned board uses the offline owner key, displays board signal bars and keeps Bluetooth after a failed join', async () => {
  const { by, button, verify, calls, unmount } = renderBluetoothSetup({ owner: true });
  await verify();
  assert.deepEqual(calls, [['verify', 'owner-key', undefined], ['scan'], ['read']]);
  by('accessibilityLabel', 'Fern, Secured, 3 of 4 signal bars').onPress();
  assert.equal(button('Connect to Wi-Fi').disabled, true);
  button('Wi-Fi password').onChange('bad-password');
  await button('Connect to Wi-Fi').onPress();
  assert.equal(by('accessibilityRole', 'alert').children, 'Password refused');
  assert.equal(button('Wi-Fi password').value, '');
  assert.ok(by('testID', 'verified-bluetooth-session'));
  await button('Identify board').onPress();
  button('Other networks').onPress();
  await button('Scan again').onPress();
  by('accessibilityLabel', 'Open guest, Open, 1 of 4 signal bars').onPress();
  assert.equal(button('Wi-Fi password'), undefined);
  await button('Connect to Wi-Fi').onPress();
  unmount();
  assert.deepEqual(calls.slice(3), [['join', 'Fern', 'bad-password', false], ['identify'], ['scan'],
    ['join', 'Open guest', '', false], ['finish', 'Open guest', false]]);
});

test('first-time access reserves a BLE claim and releases it on rejected credentials, explicit stop or navigation', async () => {
  for (const reason of ['rejected', 'stopped', 'navigation']) {
    const { button, verify, calls, unmount } = renderBluetoothSetup({ rejectAccess: reason === 'rejected' });
    await verify();
    assert.deepEqual(calls.slice(0, 2), [['claim', 1], ['verify', 'claim-key', 'fixture-envelope']]);
    if (reason === 'rejected') {
      assert.equal(button('Device access password').value, '');
      assert.equal(calls.some(([name]) => name === 'scan'), false);
    } else if (reason === 'stopped') {
      await button('Turn off pairing').onPress();
      assert.ok(calls.some(([name]) => name === 'stop'));
      assert.deepEqual(calls.at(-1), ['finish', null, false]);
    }
    unmount();
    assert.deepEqual(calls.filter(([name]) => name === 'release'), [['release', 'fixture-board', 'fixture-id']]);
  }
});

test('native Bluetooth failures offer immediate rediscovery instead of a password retry', async () => {
  for (const disconnect of ['connection_lost', 'bluetooth_timeout', 'bluetooth_io']) {
    const ui = renderBluetoothSetup({ owner: true, disconnect });
    await ui.verify();
    assert.ok(ui.button('Find device'));
    assert.equal(ui.button('Verify device'), undefined);
    ui.unmount();
  }
});

test('Bluetooth setup checks the selected board and blocks commands after ownership changes', async () => {
  const other = renderBluetoothSetup({ mismatched: true });
  await other.verify();
  assert.ok(other.button('Find device'));
  assert.deepEqual(other.calls, []);
  other.unmount();

  const { button, verify, calls, state, unmount } = renderBluetoothSetup({ owner: true });
  await verify();
  state.devices = [];
  await button('Identify board').onPress();
  assert.deepEqual(calls.at(-1), ['cancel']);
  unmount();
});

test('hidden network uses exact SSID and a successful join keeps the cloud claim', async () => {
  const { button, verify, calls, unmount } = renderBluetoothSetup();
  await verify();
  button('Use hidden network').onPress();
  button('Hidden Wi-Fi name').onChange(' Garden ');
  button('Wi-Fi password').onChange('fixture-password');
  await button('Connect to Wi-Fi').onPress();
  unmount();
  assert.deepEqual(calls.slice(-2), [['join', ' Garden ', 'fixture-password', false], ['finish', ' Garden ', false]]);
});

test('firmware banner links to the selected board and scopes dismissal to its owner, pairing and release', async () => {
  const board = { deviceId: 'fixture-board', ownershipEpoch: 4 };
  const directory = { devices: [board], activeDeviceId: board.deviceId, uid: 'fixture-owner' };
  const storage = new Map();
  const navigation = [];
  const eligible = { ready: true, canUpdate: true, currentVersion: '3.2.16', availableVersion: '3.2.17' };
  let response = eligible, version, effect;
  const Banner = loadRoute('../src/components/FirmwareUpdateBanner.tsx', {
    react: {
      useState: () => [version, value => { version = value; }],
      useEffect: callback => { effect = callback; }, useRef: current => ({ current }),
    },
    'react-native': { ...native, AppState: { addEventListener: () => ({ remove: noop }) } },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ bottom: 0 }) },
    '@react-native-async-storage/async-storage': { __esModule: true, default: {
      getItem: async key => storage.get(key), setItem: async (key, value) => storage.set(key, value),
    } },
    'expo-router': { useRouter: () => ({ push: href => navigation.push(href) }) },
    '../theme/theme': { useThemeColors: () => theme, borderRadius: scale, shadows: {} },
    '../store/deviceDirectory': { useDeviceDirectory: () => directory },
    '../services/ownedDevices': { fetchDeviceFirmware: async id => {
      assert.equal(id, board.deviceId);
      return response;
    } },
  }, 'FirmwareUpdateBanner', { setInterval: noop, clearInterval: noop });
  const render = async (reportedVersion, hidden = false) => {
    const notice = Banner({ deviceId: board.deviceId, deviceName: 'Basil', reportedVersion, hidden });
    if (!notice) return null;
    version = null;
    notice.type(notice);
    const cleanup = effect();
    await new Promise(resolve => setImmediate(resolve));
    cleanup();
    return notice.type(notice);
  };
  assert.equal(await render(undefined, true), null);
  const [review, dismiss] = collect(await render(), node => node.accessibilityRole === 'button');
  review.onPress();
  assert.equal(navigation[0].pathname, '/manage-devices/[deviceId]');
  assert.deepEqual({ ...navigation[0].params }, { deviceId: board.deviceId, view: 'firmware', returnTo: 'dashboard' });
  dismiss.onPress();
  assert.equal(await render(), null);
  directory.uid = 'next-owner';
  assert.ok(await render());
  directory.uid = 'fixture-owner';
  board.ownershipEpoch++;
  assert.ok(await render());
  board.ownershipEpoch--;
  response = { ...eligible, availableVersion: '3.2.18' };
  assert.ok(await render());
  assert.equal(await render('3.2.18'), null);
  for (const state of [{ ready: false }, { canUpdate: false }, { job: { state: 'queued' } },
    { job: { state: 'downloading' } }, { currentVersion: '3.2.18' }, { availableVersion: null }]) {
    response = { ...eligible, availableVersion: '3.2.18', ...state };
    assert.equal(await render(), null);
  }
  response = { ...eligible, availableVersion: '3.2.18' };
  directory.activeDeviceId = 'other-board';
  assert.equal(await render(), null);
});

test('firmware details show matching notes with an explicit owner confirmation and tolerate earlier servers', async () => {
  let slots = [], cursor = 0, effects = [];
  const installs = [];
  const device = { deviceId: 'fixture-board', name: 'Fixture', ownershipEpoch: 3 };
  const state = { devices: [device], uid: 'fixture-owner' };
  const updates = { currentVersion: '3.2.16', availableVersion: '3.2.17', ready: true, canUpdate: true,
    job: null, releaseNotes: ['Wi-Fi list', 'Signal bars', 'Clearer lights', 'Bluetooth retry'] };
  let response;
  const Panel = loadRoute('../src/components/ManagedDevicesPanel.tsx', {
    react: {
      useState(initial) {
        const slot = cursor++;
        if (!(slot in slots)) slots[slot] = typeof initial === 'function' ? initial() : initial;
        return [slots[slot], value => { slots[slot] = typeof value === 'function' ? value(slots[slot]) : value; }];
      },
      useRef: current => ({ current }), useEffect: fn => effects.push(fn),
    },
    'react-native': { ...native, AppState: { currentState: 'active', addEventListener: () => ({ remove: noop }) } },
    'expo-router': { useIsFocused: () => true },
    '../theme/theme': { useThemeColors: () => theme, spacing: scale, typography: {}, borderRadius: scale },
    '../services/deviceTransport': { isDeviceTransportAvailable: () => false, isWebDoctorAvailable: () => false },
    '../services/ownedDevices': {
      fetchDeviceFirmware: async () => response,
      installDeviceFirmware: async (...args) => { installs.push(args); return { ...updates, job: { state: 'queued' } }; },
    },
    '../store/deviceDirectory': { useDeviceDirectory: Object.assign(() => state, { getState: () => state }) },
    '../store/useAppStore': { __esModule: true, default: select => select({}) },
    '../hooks/useOwnedDevicePresence': { useOwnedDevicePresence: () => () => 'online' },
  }, 'ManagedDevicesPanel', { setTimeout: noop, clearTimeout: noop });

  const tree = Panel({ deviceId: device.deviceId, initialView: 'firmware' });
  const component = collect(tree, node => node.type?.name === 'FirmwareUpdatePanel')[0];
  const button = (tree, label) => collect(tree, node => node.label === label)[0];
  const notes = tree => collect(tree, node => node.type?.name === 'FirmwareReleaseNotes')[0];
  function render() {
    cursor = 0;
    effects = [];
    return component.type(component);
  }
  async function mount(status) {
    slots = [];
    response = status;
    render();
    effects.forEach(effect => effect());
    await new Promise(resolve => setImmediate(resolve));
    return render();
  }
  const offered = await mount(updates);
  const section = notes(offered);
  assert.equal(section.version, updates.availableVersion);
  const details = section.type(section);
  assert.equal(collect(details, node => node.role === 'listitem').length, 3);
  collect(details, node => node.accessibilityState?.expanded === false)[0].onPress();
  render();
  assert.equal(collect(section.type(section), node => node.role === 'listitem').length, 4);
  button(offered, 'Update firmware').onPress();
  assert.equal(installs.length, 0);
  const confirm = render();
  assert.equal(notes(confirm), undefined);
  await button(confirm, 'Start update').onPress();
  assert.deepEqual(installs[0].slice(0, 3), ['fixture-board', '3.2.17', 3]);
  assert.equal(notes(render()), undefined);
  assert.equal(button(render(), 'Update firmware'), undefined);

  const legacy = notes(await mount({ ...updates, releaseNotes: undefined }));
  assert.ok(collect(legacy.type(legacy), node => node.children === 'Release notes aren’t available for this update.').length);
  const current = await mount({ ...updates, currentVersion: '3.2.17', availableVersion: null });
  assert.equal(notes(current).version, '3.2.17');
  assert.equal(button(current, 'Update firmware'), undefined);
  const other = await mount({ ...updates, canUpdate: false });
  assert.equal(notes(other), undefined);
  assert.equal(button(other, 'Update firmware'), undefined);
  assert.equal(installs.length, 1);
});
