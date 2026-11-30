import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';
import { SENSOR_METRIC_CONFIG } from '../src/utils/sensorSets.ts';
import { getPlantTargets } from '../src/utils/plantThresholds.ts';
import * as sensorPreferences from '../src/utils/sensorPreferences.ts';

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

function loadRoute(file, mocks) {
  const source = readFileSync(new URL(`../app/${file}`, import.meta.url), 'utf8');
  const output = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText;
  const modules = {
    react: { useMemo: callback => callback(), useState: value => [value, noop], useEffect: noop, useRef: current => ({ current }) },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': native,
    ...mocks,
  };
  const exports = {};
  vm.runInNewContext(output, { exports, require: name => modules[name] ?? {} });
  return exports.default;
}

test('native startup waits for Firebase and sends returning users to their signed-in home', () => {
  for (const OS of ['ios', 'android']) {
    const retry = () => {};
    const session = { authInitialized: false, isAuthenticated: false, authRestoreError: null, retryAuthRestore: retry, user: null };
    const Index = loadRoute('index.js', {
      'react-native': { Platform: { OS } },
      'expo-router': { Redirect: 'Redirect' },
      '../src/components/SessionRestoreNotice': { SessionRestoreNotice: 'SessionRestoreNotice' },
      '../src/hooks/useAuth': {
        __esModule: true,
        default: () => session,
        signedInHomePath: role => role === 'customer' ? '/(tabs)/market' : '/(tabs)/dashboard',
      },
      './home': { __esModule: true, default: 'HomeScreen' },
    });

    assert.deepEqual(Index(), { type: 'SessionRestoreNotice', error: null, retry });
    session.authInitialized = true;
    assert.deepEqual(Index(), { type: 'HomeScreen' });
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

test('Settings opens focused sections and no longer exposes manual device assignments', () => {
  const user = { id: 'local-test-farmer', role: 'farmer', name: 'Test farmer' };
  const set = { id: 'saved-set', name: 'Verified test sensor set', crop: 'Lettuce', deviceId: 'test-board' };
  const state = { user, sensorSets: [set], activeSensorSetId: set.id };
  const store = Object.assign(selector => selector(state), { getState: () => state });
  let section;
  const navigation = [];
  const Settings = loadRoute('(tabs)/settings.js', {
    'expo-router': { useRouter: () => ({ push: path => navigation.push(path) }), useLocalSearchParams: () => ({ section }) },
    'expo-constants': { __esModule: true, default: { expoConfig: { version: '1.2.3' } } },
    'expo-application': { nativeApplicationVersion: '2.3.4' },
    '../../src/store/useAppStore': { __esModule: true, default: store },
    '../../src/store/deviceDirectory': { useDeviceDirectory: select => select({ uid: user.id, devices: [], confirmed: true }) },
    '../../src/components/SettingsLayout': { SettingsPage: 'SettingsPage', SettingsRow: 'SettingsRow', SettingsCard: 'SettingsCard' },
    '../../src/components/PressableScale': { default: 'PressableScale', __esModule: true },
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
  const collect = (element, matches) => !element || typeof element !== 'object' ? [] :
    Array.isArray(element) ? element.flatMap(child => collect(child, matches)) :
      [...(matches(element) ? [element] : []), ...collect(element.children, matches)];
  const overview = Settings();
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
  assert.match(JSON.stringify(Settings()), /1\.2\.3/);

  section = 'legacy-devices';
  const empty = JSON.stringify(Settings());
  assert.match(empty, /No paired devices/);
  assert.doesNotMatch(empty, /Previous device assignments|Previous device settings|Verified test sensor set|Enter the Firebase device ID/);
});

test('Manage devices exposes paired boards and opens crop logs by device', () => {
  const navigation = [];
  const Manage = loadRoute('(tabs)/manage-devices.js', {
    'expo-router': { useRouter: () => ({ push: href => navigation.push(href) }) },
    '../../src/components/SettingsLayout': { SettingsPage: 'SettingsPage' },
    '../../src/components/ManagedDevicesPanel': { ManagedDevicesPanel: 'ManagedDevicesPanel' },
  });
  const page = Manage();
  assert.equal(page.testID, 'manage-devices-page');
  assert.equal(page.children.type, 'ManagedDevicesPanel');
  page.children.onOpenCrop('paired-board');
  assert.equal(navigation[0].pathname, '/plant-log');
  assert.equal(navigation[0].params.deviceId, 'paired-board');
});

test('Dashboard has no selected crop or sensor cards before a device is paired', () => {
  const Dashboard = loadRoute('(tabs)/dashboard/index.js', {
    'expo-router': { useRouter: () => ({}), useIsFocused: () => true },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ bottom: 0 }) },
    'zustand/react/shallow': { useShallow: select => select },
    '../../../src/store/useAppStore': { __esModule: true, default: select => select({}) },
    '../../../src/hooks/useMultiSensorSets': { useMultiSensorSets: () => ({
      sensorSets: [], activeSetAlerts: [], visibleSensorKeys: [], history: [],
    }) },
    '../../../src/theme/theme': { useThemeColors: () => theme, borderRadius: scale, spacing: scale, typography: {} },
    '../../../src/components/transitions/ScreenTransitionProvider': { useNavigationTransition: () => noop },
  });

  const empty = JSON.stringify(Dashboard());
  assert.match(empty, /No device paired/);
  assert.match(empty, /Use the mobile app to pair a device/);
  assert.doesNotMatch(empty, /dashboard-sensor-grid|No enabled sensor channels|Methi|Genovese Basil|Baby Spinach/);
});

test('a direct logout waits for Firebase and signs out before leaving the route', async () => {
  const actions = [];
  const auth = { currentUser: null, authStateReady: async () => {
    actions.push('restore');
    auth.currentUser = { uid: 'test-user' };
  } };
  const Logout = loadRoute('logout.js', {
    react: { useState: value => [value, noop], useRef: current => ({ current }), useEffect: callback => callback() },
    '../firebase': { auth },
    '../src/hooks/useAuth': { __esModule: true, default: () => ({ logout: async () => {
      assert.equal(auth.currentUser.uid, 'test-user');
      actions.push('sign out');
      auth.currentUser = null;
    } }) },
    '../src/theme/theme': { useThemeColors: () => theme, borderRadius: scale, spacing: scale },
    'expo-router': { useRouter: () => ({ replace: route => actions.push(route) }) },
  });
  Logout();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(actions, ['restore', 'sign out', '/']);
});
