import assert from 'node:assert/strict';
import test from 'node:test';
import { SENSOR_CHANNELS, canonicalSensorChannel, isSensorEnabled, normalizeSensorPreferences } from '../src/utils/sensorPreferences.ts';

test('each measured channel can be turned off independently and re-enabled', () => {
  const keys = Object.keys(SENSOR_CHANNELS);
  for (const key of keys) {
    assert.deepEqual(keys.filter(other => isSensorEnabled(other, { [key]: false })), keys.filter(other => other !== key));
    assert.equal(isSensorEnabled(key, { [key]: true }), true);
  }
});

test('old master flags are ignored and individual choices are preserved', () => {
  const preferences = normalizeSensorPreferences({ enabled: false, ph: false });
  assert.equal(Object.hasOwn(preferences, 'enabled'), false);
  assert.equal(isSensorEnabled('ph', preferences), false);
  assert.equal(isSensorEnabled('temperature', { enabled: false }), true);
});

test('legacy combined settings keep the TDS choice without exposing EC as a sensor', () => {
  assert.equal(normalizeSensorPreferences({ ec: false }).tds, false);
  assert.equal(isSensorEnabled('tds', { ec: false, tds: true }), true);
  assert.equal(isSensorEnabled('ec', { ec: true }), false);
  assert.equal(canonicalSensorChannel('water_temperature'), 'waterTemp');
  assert.equal(isSensorEnabled('water_temperature', { waterTemp: false }), false);
});
