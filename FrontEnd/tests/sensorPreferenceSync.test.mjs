import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as preferences from '../src/utils/sensorPreferences.ts';
import * as sensorSets from '../src/utils/sensorSets.ts';

const source = readFileSync(new URL('../src/store/slices/settingsSlice.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
const tick = () => new Promise(resolve => setImmediate(resolve));

function store(updateDoc) {
  const exports = {};
  const modules = {
    '../../../firebase': { db: {} },
    'firebase/firestore': { updateDoc, doc: (_db, ...path) => path },
    '../../utils/sensorSets': sensorSets,
    '../../utils/sensorPreferences': preferences,
    '../../utils/deviceAssignment': { isRetiredDemoDeviceId: () => false },
  };
  runInNewContext(outputText, { exports, require: name => modules[name], console: { warn() {} } });
  const state = { user: { id: 'farmer', role: 'farmer' } };
  const set = update => Object.assign(state, typeof update === 'function' ? update(state) : update);
  Object.assign(state, exports.createSettingsSlice(set, () => state));
  return state;
}

test('a sensor change remains queued across restart and syncs one scoped field', async () => {
  const offline = store(async () => { throw new Error('Offline'); });
  offline.toggleFarmerSubFeature('sensors', 'ph');
  await tick();
  assert.equal(offline.farmerFeatures.sensors.ph, false);
  assert.equal(offline.pendingSensorFlagsByUid.farmer.ph, false);

  const writes = [];
  const restored = store(async (...args) => writes.push(args));
  restored.pendingSensorFlagsByUid = JSON.parse(JSON.stringify(offline.pendingSensorFlagsByUid));
  restored.user = { id: 'another', role: 'farmer' };
  await restored.syncPendingSensorFlags();
  assert.equal(writes.length, 0);
  restored.user = { id: 'farmer', role: 'farmer' };
  await restored.syncPendingSensorFlags();
  assert.deepEqual(JSON.parse(JSON.stringify(writes)), [[['users', 'farmer'], { 'preferences.farmerFeatures.sensors.ph': false }]]);
  assert.equal(Object.hasOwn(restored.pendingSensorFlagsByUid, 'farmer'), false);
});

test('an earlier write acknowledgment never clears a newer choice', async () => {
  const writes = [];
  const resolves = [];
  const settings = store((_ref, data) => new Promise(resolve => { writes.push(data); resolves.push(resolve); }));
  settings.toggleFarmerSubFeature('sensors', 'ph');
  settings.toggleFarmerSubFeature('sensors', 'ph');
  assert.equal(settings.farmerFeatures.sensors.ph, true);
  resolves.shift()();
  await tick();
  assert.deepEqual(JSON.parse(JSON.stringify(writes)), [{ 'preferences.farmerFeatures.sensors.ph': false }, { 'preferences.farmerFeatures.sensors.ph': true }]);
  resolves.shift()();
  await tick();
  assert.equal(Object.hasOwn(settings.pendingSensorFlagsByUid, 'farmer'), false);
});

test('editing an existing sensor set does not write retired sensor metadata back', async () => {
  const writes = [];
  const settings = store(async (_ref, payload) => writes.push(payload));
  const legacy = { ...sensorSets.LEGACY_SENSOR_SET_PRESETS[0], thresholds: { tds: { min: 600, max: 900 }, ec: { min: 1, max: 2 } },
    sensorIds: ['ec-a-01', 'tds-a-01'], sensorTypes: ['Toroidal EC Probe', 'TDS probe'], calibrationOffsets: { ec: 0.2, tds: 12 } };
  await settings.saveSensorSet(legacy);
  const current = JSON.parse(JSON.stringify(writes[0]['preferences.sensorSets'][0]));
  assert.deepEqual(current.sensorIds, ['tds-a-01']);
  assert.deepEqual(current.sensorTypes, ['TDS probe']);
  assert.deepEqual(current.calibrationOffsets, { tds: 12 });
  assert.deepEqual(current.thresholds, { tds: { min: 600, max: 900 } });
});
