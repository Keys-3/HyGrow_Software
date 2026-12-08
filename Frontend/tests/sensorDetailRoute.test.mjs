import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { canonicalSensorChannel, isSensorEnabled } from '../src/utils/sensorPreferences.ts';
import { SENSOR_HEALTH_KEYS, sensorNote } from '../src/utils/telemetry.ts';
import * as dashboardTelemetry from '../src/utils/dashboardTelemetry.ts';
import { targetStatus } from '../src/utils/plantThresholds.ts';
import { criticalSensorAdvice } from '../src/utils/criticalSensorAdvice.ts';

const src = readFileSync(new URL('../app/(tabs)/dashboard/[sensorId].js', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(src, {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
});

function renderRoute(sensorId, preferences = {}, current = null, activeSet, targetContext, eligible = false) {
  const jsx = (type, props) => ({ type, props });
  const modules = {
    'react/jsx-runtime': { jsx, jsxs: jsx },
    react: { useMemo: callback => callback() },
    'react-native': { useWindowDimensions: () => ({ width: 1024, fontScale: 1 }), StyleSheet: { create: styles => styles } },
    'expo-router': { Redirect: 'Redirect', useRouter: () => ({}), useLocalSearchParams: () => ({ sensorId }) },
    '../../../src/store/useAppStore': select => select({
      farmerFeatures: { sensors: preferences },
      activeSensorSetId: 'retired',
      sensorSets: [{ id: 'retired', crop: 'Lettuce' }],
    }),
    '../../../src/utils/sensorPreferences': { canonicalSensorChannel, isSensorEnabled },
    '../../../src/utils/telemetry': { SENSOR_HEALTH_KEYS, sensorNote, alertEligible: () => eligible },
    '../../../src/utils/criticalSensorAdvice': { criticalSensorAdvice },
    '../../../src/utils/dashboardTelemetry': dashboardTelemetry,
    '../../../src/utils/plantThresholds': { targetStatus },
    '../../../src/components/SensorTrend': 'SensorTrend',
    '../../../src/components/AccountWorkspace': { useAccountWorkspace: () => null },
    '../../../src/hooks/useMultiSensorSets': { useMultiSensorSets: () => ({
      activeSet, targetContext, activeTelemetry: current, source: current ? 'cloud' : 'unavailable', history: [],
    }) },
    '../../../src/utils/constants': { SENSOR_CONFIG: { temperature: { label: 'Air temperature', unit: '°C' } } },
    '../../../src/theme/theme': { useThemeColors: () => ({}), spacing: {}, typography: {}, borderRadius: {} },
  };
  const exports = {};
  runInNewContext(outputText, { exports, require: (name) => modules[name] ?? {} });
  return exports.default();
}

test('sensor detail deep links reject disabled and unsupported channels', () => {
  for (const route of [renderRoute('ph', { ph: false }), renderRoute('ec'), renderRoute('water_temperature', { waterTemp: false })]) {
    assert.equal(route.type, 'Redirect');
    assert.equal(route.props.href, '/dashboard');
  }
});

test('sensor detail deep links keep supported aliases available', () => {
  const route = renderRoute('water_temperature');
  assert.equal(typeof route.type, 'function');
  assert.equal(route.props.sensorId, 'waterTemp');
});

test('a direct link cannot show a channel disabled by the connected device', () => {
  const route = renderRoute('ph', {}, { sensorStatus: { ph: { enabled: false } } });
  const detail = route.type(route.props);
  assert.equal(detail.type, 'Redirect');
  assert.equal(detail.props.href, '/dashboard');
});

test('sensor detail uses the paired crop and its configured limits', () => {
  const route = renderRoute('temperature', {}, { temperature: 24, sensorStatus: {} }, {
    crop: 'Fenugreek (Methi)', thresholds: { temperature: { min: 21, max: 26 } },
  });
  const detail = JSON.stringify(route.type(route.props));
  assert.match(detail, /Fenugreek \(Methi\)/);
  assert.match(detail, /21.*26/);
  assert.doesNotMatch(detail, /Lettuce/);
});

test('sensor detail uses the sample period and shows the matching critical status', () => {
  const route = renderRoute('temperature', {}, { temperature: 24, sensorStatus: {} }, {
    crop: 'Lettuce', thresholds: { temperature: { min: 21, max: 26 } },
  }, { period: 'night', thresholds: { temperature: { min: 17, max: 20, warningMin: 13, warningMax: 23 } } }, true);
  const detail = JSON.stringify(route.type(route.props));
  assert.match(detail, /Night targets/);
  assert.match(detail, /Critical/);
  assert.match(detail, /critical-sensor-steps.*Bring this reading down/);
});

test('critical tips distinguish high and low readings and skip unverified and in-range values', () => {
  const target = { min: 5.5, max: 6.5 };
  assert.match(criticalSensorAdvice('ph', 4, target, true).short, /raising/);
  assert.match(criticalSensorAdvice('ph', 8, target, true).short, /lowering/);
  assert.equal(criticalSensorAdvice('ph', 8, target, false), undefined);
  assert.equal(criticalSensorAdvice('ph', 6, target, true), undefined);
});

test('sensor detail uses the same line chart component as dashboard cards', () => {
  const route = renderRoute('temperature');
  const detail = JSON.stringify(route.type(route.props));
  assert.match(detail, /"type":"SensorTrend","props":\{"readings":\[\]/);
  assert.match(detail, /"plotHeight":224/);
});
