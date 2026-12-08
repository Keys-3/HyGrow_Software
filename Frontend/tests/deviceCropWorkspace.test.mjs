import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { getVisibleSensorKeys } from '../src/utils/telemetry.ts';
import { plantLogWindow } from '../src/utils/plantLogWindow.ts';

const source = readFileSync(new URL('../src/components/DeviceCropWorkspace.js', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
} });
const uid = 'farmer';
const inactiveDevice = { deviceId: 'board-a', name: 'Nursery', ownershipEpoch: 3 };
const activeDevice = { deviceId: 'board-b', name: 'Greenhouse', ownershipEpoch: 2, activeCycleId: 'active', activeCrop: 'Kale' };
const earlier = { id: 'earlier', deviceId: 'board-a', deviceName: 'Former nursery', ownershipEpoch: 1, crop: 'Basil', status: 'harvested' };
const active = { id: 'active', deviceId: 'board-b', deviceName: 'Former greenhouse', ownershipEpoch: 2, crop: 'Kale', status: 'active' };

function mount({ params = {}, isDetail = false, devices = [inactiveDevice, activeDevice], cycles = [earlier, active], coolify = false, telemetry = {}, period = '7d', records, workspace = null } = {}) {
  let stateIndex = 0;
  const jsx = (type, props) => ({ type, props });
  const exports = {};
  const navigations = [];
  const updates = [];
  const state = { user: { id: uid, role: 'farmer' }, farmerFeatures: { sensors: {}, analytics: { enabled: true } } };
  const modules = {
    react: {
      useCallback: callback => callback, useEffect() {}, useMemo: callback => callback(), useRef: current => ({ current }),
      useState(initial) {
        const index = stateIndex++;
        const value = index === 0 ? { uid, settled: true, items: cycles } : index === 1 && records ? records : initial === '7d' ? period : initial;
        return [value, update => updates.push(update)];
      },
    },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': { Platform: { OS: 'web' }, StyleSheet: { create: styles => styles }, ScrollView: 'ScrollView',
      useWindowDimensions: () => ({ width: 390 }) },
    'expo-router': { useIsFocused: () => true, useLocalSearchParams: () => params,
      useRouter: () => ({ push: href => navigations.push(href) }) },
    '../services/coolifyAccount': { usesCoolifyAccounts: coolify, getCoolifySessionUid: () => uid },
    '../store/useAppStore': { __esModule: true, default: select => select(state) },
    '../store/deviceDirectory': { managedSetId: id => 'device:' + id },
    './AccountWorkspace': { useAccountWorkspace: () => workspace },
    '../hooks/useWorkspaceDevices': { useWorkspaceDevices: () => ({ directory: { uid, devices, activeDeviceId: 'board-b' }, select: () => {}, refresh: () => {} }) },
    '../hooks/useWorkspaceTelemetry': { useWorkspaceTelemetry: () => ({}) },
    '../utils/plantLogWindow': { plantLogWindow },
    '../utils/plantThresholds': { getFarmDateString: () => '2026-11-30' },
    '../utils/cropStages': { estimateCropStage: () => ({ stage: 'Vegetative' }) },
    '../utils/sensorPreferences': { SENSOR_CHANNELS: {} },
    '../utils/telemetry': { getVisibleSensorKeys },
    '../hooks/useSensorData': { __esModule: true, default: () => telemetry },
    '../theme/theme': { useThemeColors: () => ({}), spacing: {}, borderRadius: {}, typography: {} },
    './PlantEvidenceWorkspace': { __esModule: true, default: 'PlantEvidenceWorkspace' },
  };
  vm.runInNewContext(outputText, { exports, require: key => modules[key] ?? {} });
  const output = exports.DeviceCropWorkspace({ isDetail, renderCatalog: props => props });
  return { output, navigations, updates };
}

function find(element, predicate) {
  if (Array.isArray(element)) return element.map(child => find(child, predicate)).find(Boolean);
  if (!element || typeof element !== 'object') return undefined;
  return predicate(element) ? element : find(element.props?.children, predicate);
}

test('Plant Logs shows the inline summary and divider on phone, tablet and desktop', () => {
  const catalogSource = readFileSync(new URL('../src/components/PlantLogsCatalog.js', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(catalogSource, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022,
  } });
  const jsx = (type, props) => ({ type, props });
  const { output } = mount();
  const catalogAt = width => {
    const exports = {};
    const modules = {
      react: { useMemo: callback => callback(), useState: initial => [initial] },
      'react/jsx-runtime': { jsx, jsxs: jsx },
      'react-native': {
        StyleSheet: { create: styles => styles }, useWindowDimensions: () => ({ width }),
        Platform: { select: options => options.web },
        ScrollView: 'ScrollView', Text: 'Text', View: 'View',
      },
      '../theme/theme': { useThemeColors: () => ({ adapt: (_dark, light) => light }),
        spacing: { sm: 8, md: 16 }, borderRadius: {}, typography: {} },
    };
    vm.runInNewContext(compiled.outputText, { exports, require: key => modules[key] ?? {} });
    return exports.default({ ...output.managedCatalog, crops: [] });
  };

  for (const width of [320, 768, 1024, 1440]) {
    const catalog = catalogAt(width);
    assert.ok(find(catalog, node => node.props?.children === '1 active crop  ·  2 devices  ·  2 recorded cycles'));
    assert.ok(find(catalog, node => node.props?.testID === 'plant-logs-divider'));
  }
});

test('catalog crop changes retain the selected device and current cycle, and empty accounts can pair a device', () => {
  const { output, navigations } = mount();
  output.managedCatalog.onManageCrop(inactiveDevice);
  output.managedCatalog.onManageCrop(activeDevice);
  assert.equal(navigations[0].params.deviceId, 'board-a');
  assert.equal(navigations[0].params.replaceCycleId, undefined);
  assert.equal(navigations[1].params.deviceId, 'board-b');
  assert.equal(navigations[1].params.replaceCycleId, 'active');
  const empty = mount({ devices: [], cycles: [] });
  assert.equal(empty.output.managedCatalog.emptyAction.label, 'Add device');
  empty.output.managedCatalog.emptyAction.onPress();
  assert.equal(empty.navigations[0], '/manage-devices');
});

test('Plant Logs lists each owned board once and keeps earlier crop records accessible', () => {
  const { output, navigations } = mount();
  const { crops, onOpen } = output.managedCatalog;
  assert.deepEqual(Array.from(crops, item => item.name), ['Nursery', 'Greenhouse', 'Basil']);
  assert.equal(crops[0].status, 'No crop assigned');
  assert.equal(crops[1].cropName, 'Kale');
  onOpen(crops[0]);
  onOpen(crops[2]);
  onOpen(crops[1]);
  assert.match(JSON.stringify(navigations[0]), /"deviceId":"board-a"/);
  assert.equal(navigations[0].params.cycleId, undefined);
  assert.equal(navigations[1].params.cycleId, 'earlier');
  assert.equal(navigations[2].params.cycleId, 'active');
});

test('admin opens a selected farmer’s crop overview and its detailed logs', () => {
  const workspace = { actorId: 'administrator', account: { id: uid, role: 'farmer' } };
  const params = { mode: 'paired', deviceId: active.deviceId, cycleId: active.id };
  const { output } = mount({ params, isDetail: true, workspace });
  const evidence = find(output, node => node.type === 'PlantEvidenceWorkspace');
  assert.equal(evidence.props.workspaceTelemetry.deviceId, active.deviceId);
  const detailed = mount({ params: { ...params, view: 'logs' }, isDetail: true, workspace });
  assert.ok(find(detailed.output, node => Array.isArray(node.props?.children) && node.props.children.join('') === 'Kale logs'));
});

test('opening an idle board with earlier records offers to start a crop on that board', () => {
  const { output, navigations } = mount({ isDetail: true, params: { mode: 'paired', deviceId: 'board-a' } });
  const workspace = find(output, element => element.type === 'PlantEvidenceWorkspace');
  assert.equal(workspace.props.plant, null);
  assert.equal(workspace.props.sensorSet.name, 'Nursery');
  const start = find(workspace.props.controls, element => element.props?.label === 'Choose a crop');
  assert.ok(start);
  start.props.onPress();
  assert.equal(navigations[0].pathname, '/plant-start');
  assert.equal(navigations[0].params.deviceId, 'board-a');
});

test('opening an owned board with an active crop shows that cycle without offering another', () => {
  const { output } = mount({ isDetail: true, params: { mode: 'paired', deviceId: 'board-b' } });
  const workspace = find(output, element => element.type === 'PlantEvidenceWorkspace');
  assert.equal(workspace.props.plant.name, 'Kale');
  assert.equal(workspace.props.canAdd, true);
  assert.equal(find(output, element => element.props?.label === 'Choose a crop'), undefined);
});

test('a disabled board sensor is excluded from live charts while its historical metric remains available', () => {
  const params = { mode: 'paired', deviceId: 'board-b' };
  const telemetry = { current: { deviceId: 'board-b', sensorStatus: { dht: { enabled: false, state: 'disabled' } } } };
  const historical = mount({ isDetail: true, params, telemetry });
  const trendRoute = mount({ isDetail: true, params: { ...params, view: 'trends' }, telemetry });
  const live = mount({ isDetail: true, params, telemetry, period: 'live' });
  const hasTemperature = result => find(result.output, element => element.type === 'PlantEvidenceWorkspace')
    .props.metrics.some(metric => metric.key === 'temperature');
  assert.equal(hasTemperature(historical), true);
  assert.equal(hasTemperature(trendRoute), true);
  assert.equal(hasTemperature(live), false);
});

test('Coolify opens the existing log editor on an active cycle to add an observation', () => {
  const options = { isDetail: true, params: { mode: 'paired', deviceId: 'board-b' } };
  const result = mount(options);
  const workspace = find(result.output, element => element.type === 'PlantEvidenceWorkspace');
  assert.ok(workspace.props.canAdd);
  workspace.props.onAdd();
  assert.deepEqual(result.navigations, []);
  assert.equal(result.updates.at(-1), 'log');
});

test('an overview opens a separate detailed logs page scoped to the same crop', () => {
  const result = mount({ isDetail: true, params: { mode: 'paired', deviceId: 'board-b' } });
  const overview = find(result.output, element => element.type === 'PlantEvidenceWorkspace');
  find(overview.props.controls, element => element.props?.label === 'Detailed logs').props.onPress();
  const [destination] = result.navigations;
  assert.equal(destination.pathname, '/plant-log');
  assert.equal(destination.params.deviceId, active.deviceId);
  assert.equal(destination.params.cycleId, active.id);
  assert.equal(destination.params.view, 'logs');
  const details = mount({ isDetail: true, params: destination.params });
  assert.equal(find(details.output, element => element.type === 'PlantEvidenceWorkspace'), undefined);
  assert.ok(find(details.output, element => element.props?.label === 'Sync latest records'));
  assert.ok(find(details.output, element => element.props?.label === 'Add manual log'));
  assert.ok(find(details.output, element => element.props?.label === 'Save current readings'));
  assert.ok(find(details.output, element => element.props?.label === 'Export logs'));
  assert.equal(find(details.output, element => element.props?.label === 'Observations (0)'), undefined);
});

test('a day card shows its actual sample count and manages notes and photos together', () => {
  const dateString = '2026-11-30';
  const result = mount({ isDetail: true, params: { mode: 'paired', deviceId: active.deviceId, cycleId: active.id, view: 'logs' },
    records: { scope: JSON.stringify([uid, active.deviceId, active.ownershipEpoch, active.id]),
      days: [{ dateString, sampleCount: 3, readings: { temperature: 22 } }],
      notes: [{ id: 'fixture-observation', dateString, notes: 'First leaf', imageUrl: 'fixture-photo' }] } });
  assert.ok(find(result.output, element => Array.isArray(element.props?.children) && element.props.children[0] === 3));
  for (const label of ['Add note', 'Add photo', 'Remove photo…', 'Delete day…']) {
    assert.ok(find(result.output, element => element.props?.label === label), label);
  }
});

test('the active crop exposes harvest in the workspace toolbar and opens confirmation', () => {
  const result = mount({ isDetail: true, params: { mode: 'paired', deviceId: 'board-b' }, coolify: true });
  const workspace = find(result.output, element => element.type === 'PlantEvidenceWorkspace');
  workspace.props.onMarkHarvested();
  assert.equal(result.updates.at(-1)(null), 'harvest');
  assert.equal(find(result.output, element => element.props?.label === 'Mark harvested'), undefined);

  const archived = mount({ isDetail: true, params: { mode: 'paired', deviceId: 'board-a', cycleId: 'earlier' } });
  const archivedWorkspace = find(archived.output, element => element.type === 'PlantEvidenceWorkspace');
  assert.equal(archivedWorkspace.props.onMarkHarvested, undefined);
});

test('Plant Logs shows the offline state only for an owned device after loading', () => {
  const params = { mode: 'paired', deviceId: 'board-b' };
  for (const [telemetry, expected] of [
    [{ loading: true, stale: true }, false],
    [{ loading: false, stale: true }, true],
    [{ loading: false, stale: false }, false],
  ]) {
    const { output } = mount({ isDetail: true, params, telemetry });
    const workspace = find(output, element => element.type === 'PlantEvidenceWorkspace');
    assert.equal(workspace.props.deviceOffline, expected);
  }

  const { output } = mount({ isDetail: true, params: { mode: 'paired', deviceId: 'board-a', cycleId: 'earlier' },
    telemetry: { loading: false, stale: true } });
  const workspace = find(output, element => element.type === 'PlantEvidenceWorkspace');
  assert.equal(workspace.props.deviceOffline, false);
});

test('a board-specific crop form does not switch to another board when the requested one is occupied', () => {
  const route = readFileSync(new URL('../app/(tabs)/plant-start.tsx', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(route, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022,
  } });
  const jsx = (type, props) => ({ type, props });
  const exports = {};
  const deviceDirectory = { uid, activeDeviceId: inactiveDevice.deviceId, devices: [inactiveDevice, activeDevice] };
  const modules = {
    react: { useMemo: callback => callback(), useRef: current => ({ current }), useState: initial => [initial, () => {}] },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': { Platform: { select: options => options.web }, StyleSheet: { create: styles => styles } },
    'expo-router': { useIsFocused: () => true, useLocalSearchParams: () => ({ deviceId: activeDevice.deviceId }),
      useNavigation: () => ({}), useRouter: () => ({}) },
    '../../src/store/deviceDirectory': { useDeviceDirectory: () => deviceDirectory },
    '../../src/components/AccountWorkspace': { useAccountWorkspace: () => null },
    '../../src/hooks/useWorkspaceDevices': { useWorkspaceDevices: () => ({ directory: deviceDirectory, select: () => {}, refresh: () => {} }) },
    '../../src/store/useAppStore': { __esModule: true, default: select => select({ user: { id: uid } }) },
    '../../src/utils/plantThresholds': { getFarmDateString: () => '2026-11-30' },
    '../../src/theme/theme': { useThemeColors: () => ({ adapt: (_, light) => light }), spacing: {}, borderRadius: {}, typography: {} },
  };
  vm.runInNewContext(compiled.outputText, { exports, require: key => modules[key] ?? {} });
  const routeElement = exports.default();
  const screen = routeElement.type(routeElement.props);
  const rendered = JSON.stringify(screen.type(screen.props));
  assert.match(rendered, /"accessibilityLabel":"Device, Greenhouse"/);
  assert.match(rendered, /Harvest this device’s active crop before starting another/);
  assert.doesNotMatch(rendered, /Nursery/);
});
