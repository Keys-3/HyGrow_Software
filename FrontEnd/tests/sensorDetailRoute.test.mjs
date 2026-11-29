import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { canonicalSensorChannel, isSensorEnabled } from '../src/utils/sensorPreferences.ts';
import { SENSOR_HEALTH_KEYS } from '../src/utils/telemetry.ts';

const src = readFileSync(new URL('../app/(tabs)/dashboard/[sensorId].js', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(src, {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
});

function renderRoute(sensorId, preferences = {}, current = null) {
  const jsx = (type, props) => ({ type, props });
  const modules = {
    'react/jsx-runtime': { jsx, jsxs: jsx },
    react: { useMemo: callback => callback() },
    'react-native': { Platform: { select: styles => styles.web ?? styles.default }, StyleSheet: { create: styles => styles } },
    'expo-router': { Redirect: 'Redirect', useRouter: () => ({}), useLocalSearchParams: () => ({ sensorId }) },
    '../../../src/store/useAppStore': select => select({ farmerFeatures: { sensors: preferences }, sensorSets: [] }),
    '../../../src/utils/sensorPreferences': { canonicalSensorChannel, isSensorEnabled },
    '../../../src/utils/telemetry': { SENSOR_HEALTH_KEYS },
    '../../../src/hooks/usePlantTargets': { usePlantTargets: () => ({ thresholds: {} }) },
    '../../../src/hooks/useEffectiveSensorData': () => ({ current }),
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
