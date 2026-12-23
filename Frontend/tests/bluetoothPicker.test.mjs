import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const noop = () => {};
const jsx = (type, props, key) => ({ type, key, ...props });
const board = { deviceId: 'fixture-board', name: 'Garden', ownershipEpoch: 2 };
const link = { uid: 'fixture-owner', deviceId: board.deviceId, ownershipEpoch: 2, phase: 'connected', devices: [] };

function fixture(component, overrides = {}) {
  const slots = [];
  const effects = [];
  const actions = [];
  let cursor = 0;
  const source = readFileSync(new URL('../src/components/' + component + '.tsx', import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
  } });
  const directory = { uid: link.uid, activeDeviceId: board.deviceId, devices: [board] };
  let state = { ...link };
  const modules = {
    react: {
      useState(initial) {
        const index = cursor++;
        if (!(index in slots)) slots[index] = initial;
        return [slots[index], value => { slots[index] = typeof value === 'function' ? value(slots[index]) : value; }];
      },
      useMemo: fn => fn(), useEffect: callback => effects.push(callback), useRef: current => ({ current }),
    },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': { Platform: { OS: 'android' }, StyleSheet: { create: styles => styles }, Keyboard: { dismiss: noop } },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    'lucide-react-native': {},
    './AccountWorkspace': { useAccountWorkspace: () => null },
    './PressableScale': { PressableScale: 'PressableScale' },
    './IotConnectionModal': { __esModule: true, default: 'Picker' },
    './BluetoothModeControl': { BluetoothModeControl: 'Setup' },
    '../store/useAppStore': { __esModule: true, default: select => select({ user: { id: link.uid, role: 'farmer' }, connectionMode: 'cloud',
      setConnectionMode: mode => actions.push(mode) }) },
    '../services/deviceTransport': { isDeviceTransportAvailable: () => true },
    '../store/deviceDirectory': { useDeviceDirectory: select => select(directory) },
    '../store/bluetoothMode': {
      useBluetoothMode: Object.assign(select => select(state), { getState: () => state }),
      disconnectBluetooth: () => actions.push('disconnect'), stopBluetooth: () => actions.push('stop'),
      startBluetoothScan: () => actions.push('scan'), connectBluetooth: (...args) => actions.push(args),
    },
    '../theme/theme': { useThemeColors: () => ({}), typography: {}, spacing: {}, borderRadius: {}, shadows: {} },
    ...overrides,
  };
  const exports = {};
  vm.runInNewContext(outputText, { exports, require: name => modules[name] });
  const render = (props = {}) => {
    cursor = 0;
    effects.length = 0;
    state = props.bluetooth ?? state;
    return (exports[component] ?? exports.default)(props);
  };
  return { render, actions, directory, mount: () => {
    const cleanups = effects.map(effect => effect());
    return () => cleanups.forEach(cleanup => cleanup?.());
  } };
}

function find(node, prop, value) {
  if (Array.isArray(node)) return node.map(child => find(child, prop, value)).find(Boolean);
  if (!node || typeof node !== 'object') return;
  return node[prop] === value ? node : find(node.children, prop, value);
}

test('source badge labels all live modes and never describes saved or offline readings as live', () => {
  const { render } = fixture('TelemetrySourceIcon');
  for (const [source, text] of [['cloud', 'Cloud'], ['local', 'Direct'], ['bluetooth', 'Bluetooth'],
    ['offline', 'No connection'], ['saved', 'No connection'], ['loading', 'Connecting…']]) {
    const tree = render({ source });
    assert.ok(find(tree, 'children', text));
    assert.ok(find(tree, 'accessibilityLabel', 'Reading source: ' + text));
  }
  const stale = { source: 'cloud', offline: true };
  find(render(stale), 'testID', 'dashboard-reading-source').onPress();
  assert.equal(find(render(stale), 'type', 'Picker').activeSource, null);
  assert.ok(find(render({ source: 'local', switchingTo: 'cloud' }), 'children', 'Connecting…'));
  const admin = fixture('TelemetrySourceIcon', { './AccountWorkspace': { useAccountWorkspace: () => ({}) } });
  find(admin.render({ source: 'bluetooth' }), 'testID', 'dashboard-reading-source').onPress();
  assert.equal(find(admin.render({ source: 'bluetooth' }), 'type', 'Picker').allowBluetooth, false);
});

test('closing the picker keeps verified Bluetooth and cancels discovery, while selecting another source ends it', () => {
  const { render, mount, actions, directory } = fixture('IotConnectionModal');
  const props = { bluetooth: link, activeSource: 'bluetooth', onConnected: () => {} };
  const connected = render(props);
  assert.ok(find(connected, 'children', 'Connected via Bluetooth'));
  mount()();
  assert.deepEqual(actions, []);
  assert.ok(find(connected, 'children', 'Pairing mode'));
  assert.ok(find(render({ ...props, activeSource: null }), 'children', 'Pairing mode · Waiting for fresh readings'));
  for (const mode of ['cloud', 'local', 'auto']) {
    find(render(props), 'key', mode).onPress();
    assert.deepEqual(actions.slice(-2), ['stop', mode]);
  }
  find(render(props), 'accessibilityLabel', 'End pairing and turn off Bluetooth').onPress();
  assert.equal(actions.at(-1), 'stop');
  render({ bluetooth: { ...link, phase: 'scanning' } });
  mount()();
  assert.equal(actions.at(-1), 'disconnect');
  assert.equal(find(render({ ...props, allowBluetooth: false }), 'testID', 'bluetooth-mode-toggle'), undefined);
  directory.uid = 'another-account';
  assert.equal(find(render(props), 'testID', 'bluetooth-mode-toggle'), undefined);
});

test('nearby board selection requires a device password and clears the field on submission', () => {
  const { render, actions } = fixture('BluetoothModeControl');
  const idle = render({ state: null, name: 'Garden' });
  assert.ok(find(idle, 'children', 'Find device'));
  assert.match(JSON.stringify(idle), /steady blue/);
  const nearby = { id: 'peripheral-id', name: 'Test board' };
  const props = { state: { ...link, phase: 'selecting', devices: [nearby] }, name: 'Garden' };
  const choose = () => find(render(props), 'accessibilityLabel', 'Select Test board').onPress();
  choose();
  const field = () => find(render(props), 'accessibilityLabel', 'Device access password');
  assert.equal(field().secureTextEntry, true);
  field().onSubmitEditing();
  assert.deepEqual(actions, []);
  field().onChangeText('fixture-input');
  field().onSubmitEditing();
  assert.deepEqual(actions, [[nearby.id, 'fixture-input']]);
  choose();
  assert.equal(field().value, '');
  const failed = render({ state: { ...link, phase: 'error', error: 'Try again' }, name: 'Garden' });
  assert.equal(find(failed, 'accessibilityRole', 'alert').children, 'Try again');
  assert.ok(find(failed, 'children', 'Scan again'));
});
