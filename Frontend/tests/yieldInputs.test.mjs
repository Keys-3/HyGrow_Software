import test from 'node:test';
import assert from 'node:assert/strict';
import { buildYieldReadings } from '../src/utils/yieldInputs.ts';

const fields = [
  { key: 'temperature', requiredRange: [-20, 80] },
  { key: 'humidity', requiredRange: [0, 100] },
  { key: 'ph', requiredRange: [0, 14] },
  { key: 'tds', requiredRange: [0, 10000] },
  { key: 'lightIntensity' },
];
const device = { deviceId: 'device-1', hardwareId: 'paired-board' };
const healthy = { enabled: true, simulated: false, state: 'healthy' };
const current = {
  ...device,
  temperature: 31.2,
  humidity: 0,
  ph: 6.6,
  tds: 560,
  lightIntensity: 9600,
  sensorStatus: {
    dht: healthy,
    ph: { ...healthy, simulated: true },
    tds: { ...healthy, enabled: false, state: 'disabled' },
    light: healthy,
  },
};

test('uses live measurements independently of dashboard visibility and fills only missing required fields', () => {
  const { values, sources } = buildYieldReadings(fields, device, 'Basil', { current, stale: false });
  assert.deepEqual(values, { temperature: 31.2, humidity: 0, ph: 5.75, tds: 650, lightIntensity: 9600 });
  assert.deepEqual(sources, { temperature: 'device', humidity: 'device', ph: 'crop', tds: 'crop', lightIntensity: 'device' });
});

test('rejects a stale or unrelated sample, and uses valid configured targets and manual edits', () => {
  const activeTargets = { temperature: { min: 23, max: 29 }, ph: { min: 0, max: 100 }, tds: { min: 700, max: 900 } };
  const edits = { humidity: '61.5', ph: '' };
  for (const sample of [{ current, stale: true }, { current: { ...current, deviceId: 'other' }, stale: false },
    { current: { ...current, hardwareId: 'other-board' }, stale: false }]) {
    const { values, sources } = buildYieldReadings(fields, { ...device, activeTargets }, 'Spinach', sample, edits);
    assert.deepEqual(values, { temperature: 26, humidity: '61.5', ph: '', tds: 800 });
    assert.deepEqual(sources, { temperature: 'target', humidity: 'entered', ph: 'entered', tds: 'target' });
  }
});

test('labels category-based defaults for a crop without its own preset', () => {
  const { values, sources } = buildYieldReadings(fields, device, 'Watercress', { current: null, stale: true });
  assert.equal(values.ph, 6.5);
  assert.equal(sources.ph, 'category');
  assert.equal(values.lightIntensity, undefined);
});
