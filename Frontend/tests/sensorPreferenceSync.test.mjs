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

function store(saveCoolifyPreferences) {
  const exports = {};
  const modules = {
    '../../utils/sensorSets': sensorSets,
    '../../utils/sensorPreferences': preferences,
    '../../services/coolifyAccount': { saveCoolifyPreferences },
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
  assert.deepEqual(JSON.parse(JSON.stringify(writes)), [['farmer', { sensors: { ph: false } }]]);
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
  assert.deepEqual(JSON.parse(JSON.stringify(writes)), [{ sensors: { ph: false } }, { sensors: { ph: true } }]);
  resolves.shift()();
  await tick();
  assert.equal(Object.hasOwn(settings.pendingSensorFlagsByUid, 'farmer'), false);
});
