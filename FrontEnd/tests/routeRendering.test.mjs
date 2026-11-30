import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';
import { DEFAULT_SENSOR_SETS, SENSOR_METRIC_CONFIG } from '../src/utils/sensorSets.ts';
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
  useWindowDimensions: () => ({ width: 1280, height: 800 }),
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

test('signed-in Settings renders a sensor set and its effective range', () => {
  const user = { id: 'local-test-farmer', role: 'farmer', name: 'Test farmer' };
  const set = { ...DEFAULT_SENSOR_SETS[0], name: 'Verified test sensor set', deviceId: 'test-board' };
  const state = { user, sensorSets: [set], activeSensorSetId: set.id };
  const store = Object.assign(selector => selector(state), { getState: () => state });
  const Settings = loadRoute('(tabs)/settings.js', {
    '../../src/store/useAppStore': { __esModule: true, default: store },
    '../../src/store/deviceDirectory': { useDeviceDirectory: select => select({ devices: [] }) },
    '../../src/components/ManagedDevicesPanel': { ManagedDevicesPanel: 'ManagedDevicesPanel' },
    '../../src/theme/theme': { useThemeColors: () => theme, borderRadius: scale, spacing: scale, typography: {} },
    '../../src/hooks/useAuth': { __esModule: true, default: () => ({ user }) },
    '../../src/hooks/useGoogleAccount': { useGoogleAccount: () => ({ hasPassword: true }) },
    '../../src/hooks/useAdminUsers': { __esModule: true, default: () => ({ users: [] }) },
    '../../src/hooks/useSensorData': { __esModule: true, default: () => ({}) },
    '../../src/utils/deviceAssignment': { resolveSensorDeviceId: () => set.deviceId },
    '../../src/utils/sensorPreferences': sensorPreferences,
    '../../src/components/transitions/ScreenTransitionProvider': { useNavigationTransition: () => noop },
    '../../src/utils/plantThresholds': { getPlantTargets },
    '../../src/utils/sensorSets': { DEFAULT_SENSOR_SETS, SENSOR_METRIC_CONFIG },
  });
  assert.match(JSON.stringify(Settings()), /Verified test sensor set/);
  assert.match(JSON.stringify(Settings()), /"pH"/);
  state.farmerFeatures = { sensors: { ph: false } };
  const hidden = JSON.stringify(Settings());
  assert.doesNotMatch(hidden, /"pH"/);
  assert.match(hidden, /"TDS"/);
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
