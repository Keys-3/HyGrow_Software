import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import { LEGACY_SENSOR_SET_PRESETS } from '../src/utils/sensorSets.ts';
const source = await readFile(new URL('../src/store/slices/authSlice.ts', import.meta.url), 'utf8');
const settings = await readFile(new URL('../src/store/slices/settingsSlice.ts', import.meta.url), 'utf8');
const defaults = settings.slice(settings.indexOf('export const createDefaultFarmerFeatures'), settings.indexOf('export const createSettingsSlice'));
const standalone = source.replace(/import \{ createDefaultFarmerFeatures \}[^\n]+\n/g, '')
  .replaceAll("'../../utils/sensorSets'", JSON.stringify(new URL('../src/utils/sensorSets.ts', import.meta.url).href))
  .replace("'../../utils/deviceAssignment'", JSON.stringify(new URL('../src/utils/deviceAssignment.ts', import.meta.url).href))
  .replace("'../../utils/sensorPreferences'", JSON.stringify(new URL('../src/utils/sensorPreferences.ts', import.meta.url).href))
  + '\n' + defaults;
const compiled = ts.transpileModule(standalone, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
const { createAuthSlice } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);
function makeStore() {
 let state = { sensorSets: [], activeSensorSetId: '', deviceIds: {}, deviceIdsBySet: {}, sensorData: { temperature: 27 }, lastUpdated: 'today', isDeviceOnline: true,
   activeAlerts: [{ message: 'Alice sensor alert' }], adminSelectedFarmerId: 'alice', adminSelectedCustomerId: 'customer-a' };
 const set = update => Object.assign(state, typeof update === 'function' ? update(state) : update);
 Object.assign(state, createAuthSlice(set, () => state, {}));
 return state;
}
test('logout clears private telemetry, alerts, and admin selection', () => {
 const state = makeStore();
 state.logout();
 assert.equal(state.sensorData, null);
 assert.equal(state.farmerFeatures.sensors.temperature, true);
 assert.equal(state.lastUpdated, null);
 assert.equal(state.isDeviceOnline, false);
 assert.deepEqual(state.activeAlerts, []);
 assert.equal(state.adminSelectedFarmerId, null);
 assert.equal(state.adminSelectedCustomerId, null);
});
test('account switching clears old session data while profile refresh preserves current session', () => {
 const state = makeStore();
 state.login({ id: 'alice', name: 'Alice', role: 'farmer', email: 'alice@example.test' });
 state.sensorData = { temperature: 21 };
 state.login({ id: 'alice', name: 'Updated Alice', role: 'farmer', email: 'alice@example.test' });
 assert.deepEqual(state.sensorData, { temperature: 21 });
 state.login({ id: 'bob', name: 'Bob', role: 'customer', email: 'bob@example.test' });
 assert.equal(state.sensorData, null);
 assert.deepEqual(state.activeAlerts, []);
});

test('fresh accounts and sign-out have no device profiles or active device', () => {
 const state = makeStore();
 state.login({ id: 'fresh', role: 'farmer' });
 assert.deepEqual(state.sensorSets, []);
 assert.equal(state.activeSensorSetId, '');
 state.logout();
 assert.deepEqual(state.sensorSets, []);
 assert.equal(state.activeSensorSetId, '');
});

test('account restore hides untouched device presets from both cloud and local settings', () => {
 const presets = LEGACY_SENSOR_SET_PRESETS;
 const state = makeStore();
 const oldSets = presets.map((set, index) => ({ ...set, deviceId: `esp32-farm-0${index + 1}` }));
 oldSets[0] = { ...oldSets[0], name: 'Main NFT Bay', crop: 'Butterhead Lettuce' };
 state.accountSettingsByUid = { local: { sensorSets: oldSets, activeSensorSetId: 'set-nursery' } };
 state.login({ id: 'local', role: 'farmer' });
 assert.deepEqual(state.sensorSets, []);
 assert.equal(state.activeSensorSetId, '');
 state.login({ id: 'cloud', role: 'farmer', preferences: { sensorSets: oldSets } });
 assert.deepEqual(state.sensorSets, []);
 assert.equal(state.activeSensorSetId, '');
});

test('account restore retains real legacy assignments and user-edited profiles', () => {
 const presets = LEGACY_SENSOR_SET_PRESETS;
 const state = makeStore();
 const custom = { id: 'set-greenhouse', name: 'Greenhouse', crop: 'Kale', deviceId: '', thresholds: {} };
 const edited = { ...presets[2], thresholds: { ...presets[2].thresholds, humidity: { min: 52, max: 69 } } };
 state.login({ id: 'assigned', role: 'farmer', preferences: {
   deviceId: 'real-main-board', deviceIdsBySet: { 'set-dwc': 'real-dwc-board' },
 } });
 assert.deepEqual(state.sensorSets.map(set => set.id), ['set-main', 'set-dwc']);
 assert.equal(state.activeSensorSetId, 'set-main');
 state.login({ id: 'edited', role: 'farmer', preferences: { sensorSets: [...presets.slice(0, 2), edited, custom] } });
 assert.deepEqual(state.sensorSets, [edited, custom]);
});

test('remembered LAN settings are available only to their account', () => {
 const alice = { id: 'alice', name: 'Alice', role: 'farmer', email: 'alice@example.test' };
 const bob = { id: 'bob', name: 'Bob', role: 'farmer', email: 'bob@example.test' };
 const state = makeStore();
 state.login(alice);
 const device = { ip: '192.168.0.2', deviceId: 'alice-board' };
 state.localDevice = device;
 state.connectionMode = 'local';
 state.logout();
 state.login(bob);
 assert.equal(state.localDevice, null);
 assert.equal(state.connectionMode, 'auto');
 state.login(alice);
 assert.deepEqual(state.localDevice, device);
 assert.equal(state.connectionMode, 'local');
});

test('account restore skips a retired selected device and preserves real saved assignments', () => {
 const state = makeStore();
 const sensorSets = [{ id: 'set-main', deviceId: 'main-board', zone: 'Previous bay', zoneId: 'old-bay' }, { id: 'set-nursery', deviceId: 'esp32-farm-03' }];
 const user = { id: 'owner', role: 'farmer', preferences: {
   sensorSets, deviceIdsBySet: { 'set-main': 'esp32-farm-01', 'set-nursery': 'esp32-farm-03' },
 } };
 state.deviceIdsBySet = { owner: { 'set-main': 'owner-board' } };
 state.accountSettingsByUid = { owner: { sensorSets, activeSensorSetId: 'set-nursery' } };
 state.login(user);
 assert.equal(state.activeSensorSetId, 'set-main');
 assert.equal(state.deviceIdsBySet.owner['set-main'], 'owner-board');
 assert.deepEqual(state.sensorSets[0], { id: 'set-main', deviceId: 'main-board', thresholds: {} });
 state.activeSensorSetId = 'set-nursery';
 state.login(user);
 assert.equal(state.activeSensorSetId, 'set-main');
});

test('a saved empty profile list does not recreate deleted legacy assignments', () => {
 const state = makeStore();
 state.deviceIdsBySet = { owner: { 'set-main': 'real-main-board' } };
 state.login({ id: 'owner', role: 'farmer', preferences: { sensorSets: [] } });
 assert.deepEqual(state.sensorSets, []);
 assert.equal(state.activeSensorSetId, '');
});

test('older partial preferences restore independent sensor choices and default feature controls', () => {
 const state = makeStore();
 state.login({ id: 'owner', role: 'farmer', preferences: { farmerFeatures: { sensors: { ec: false, ph: false }, aiTools: { yieldPrediction: false } } } });
 assert.equal(state.farmerFeatures.sensors.ph, false);
 assert.equal(state.farmerFeatures.sensors.tds, false);
 assert.equal(state.farmerFeatures.sensors.waterTemp, true);
 assert.equal(Object.hasOwn(state.farmerFeatures.sensors, 'ec'), false);
 assert.equal(state.farmerFeatures.aiTools.yieldPrediction, false);
 assert.equal(state.farmerFeatures.aiTools.enabled, true);
});

test('an offline sensor change overrides stale cloud preferences only for its own account', () => {
 const state = makeStore();
 state.pendingSensorFlagsByUid = { owner: { ph: false } };
 const preferences = { farmerFeatures: { sensors: { ph: true, lightIntensity: false } } };
 state.login({ id: 'other', role: 'farmer', preferences });
 assert.equal(state.farmerFeatures.sensors.ph, true);
 state.login({ id: 'owner', role: 'farmer', preferences });
 assert.equal(state.farmerFeatures.sensors.ph, false);
 assert.equal(state.farmerFeatures.sensors.lightIntensity, false);
});
