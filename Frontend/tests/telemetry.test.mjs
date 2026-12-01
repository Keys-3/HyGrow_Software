import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTelemetry, freshness, appendHistory, selectTelemetry, sensorNote, chartPoints, alertEligible, formatSampleAge, shouldBreakTelemetryTrend } from '../src/utils/telemetry.ts';

const sample = (extra = {}) => ({ schemaVersion: 1, deviceId: 'grow-01', hardwareId: 'esp32-aabbccddeeff', bootId: 'boot-a', sampleSequence: 1, sampledUptimeMs: 2000, sampleAgeMs: 20, readIntervalMs: 2000,
  temp_c: 0, humidity: null, ph_val: 6, tds_ppm: 950, wl_percent: 0, lux: null, vpd_kpa: null, water_temp_c: 22,
  sensorStatus: Object.fromEntries(['dht','ph','tds','water_level','light','water_temp'].map(key => [key, { enabled: true, simulated: key === 'ph', state: 'healthy' }])),
  tds_comp_using_fake_water_temp: true, ...extra });
const read = (extra = {}, source = 'local', now = 100000) => normalizeTelemetry(sample(extra), 'grow-01', source, now);

test('canonical readings preserve null and zero without inventing EC, CO2 or actuators', () => {
  const result = read();
  assert.equal(result.temperature, 0); assert.equal(result.waterLevel, 0); assert.equal(result.humidity, null);
  assert.equal(result.tds, 950); assert.equal(Object.hasOwn(result, 'ec'), false); assert.equal(result.co2, null);
  assert.equal(result.pumpStatus, null); assert.equal(result.autoMode, null);
  assert.equal(read({temp_c: Infinity}).temperature, null);
  assert.equal(read({sensorStatus: {...sample().sensorStatus, dht: {enabled:true,simulated:false,state:'failing'}}}).temperature, null);
});
test('rejects another device, unsupported schema and malformed identities or sequencing', () => {
  for (const extra of [{ deviceId:'other' }, {schemaVersion:2}, {hardwareId:''}, {bootId:''}, {sampleSequence:-1}, {sampleSequence:1.5}, {sampleAgeMs:-1}, {readIntervalMs:0}, {readIntervalMs:3e20}]) {
    assert.throws(() => read(extra));
  }
});
test('cloud age includes elapsed server timestamp time and stale changes without another snapshot', () => {
  const cloud = read({lastUpdated:{toMillis: () => 95000}}, 'cloud');
  assert.equal(freshness(cloud,100000).sampleAgeMs,5020);
  assert.equal(freshness(cloud,126000).stale,true);
  assert.equal(freshness(read({lastUpdated:null},'cloud'),100000).stale,true);
  assert.equal(freshness(read({lastUpdated:{toMillis:()=>200000}},'cloud'),100000).stale,true);
});
test('relative age uses sample time and ages without another delivery', () => {
  const cloud = read({ lastUpdated: { toMillis: () => 95000 }, sampleAgeMs: 5000 }, 'cloud');
  const sampledAt = Date.parse(cloud.lastSensorTimestamp);
  assert.equal(sampledAt, 90000);
  assert.equal(formatSampleAge(freshness(cloud, sampledAt + 59000).sampleAgeMs), 'Just now');
  assert.equal(formatSampleAge(freshness(cloud, sampledAt + 60000).sampleAgeMs), '1 min ago');
  assert.equal(formatSampleAge(freshness(cloud, sampledAt + 3600000).sampleAgeMs), '1 hr ago');
});
test('trend gaps are distinct from accepted cloud cadence and do not connect across a reboot', () => {
  const local = read();
  assert.equal(shouldBreakTelemetryTrend(local, read({ sampledUptimeMs: 6000 })), false);
  assert.equal(shouldBreakTelemetryTrend(local, read({ sampledUptimeMs: 20000 })), true);
  const cloud = { ...local, source: 'cloud', uploadIntervalMs: 30000 };
  assert.equal(shouldBreakTelemetryTrend(cloud, { ...cloud, sampledUptimeMs: 32000 }), false);
  assert.equal(shouldBreakTelemetryTrend(cloud, { ...cloud, sampledUptimeMs: 95000 }), true);
  assert.equal(shouldBreakTelemetryTrend(cloud, { ...cloud, bootId: 'boot-b' }), true);
});
test('startup and sensor failure are separate from reachable transport', () => {
  const f = freshness(read({sampleSequence:0,sampledUptimeMs:0,sampleAgeMs:null}),100000);
  assert.equal(f.stale,true); assert.equal(f.reachable,true);
  assert.equal(appendHistory([],read({sampleSequence:0,sampledUptimeMs:0,sampleAgeMs:null})).length,0);
});
test('history deduplicates same sample, ignores regressions, bounds observations and resets boot/provenance', () => {
  let history = appendHistory([],read());
  history = appendHistory(history,read({sampleAgeMs:100})); assert.equal(history.length,1);
  history = appendHistory(history,read({sampleSequence:0,sampledUptimeMs:0,sampleAgeMs:null})); assert.equal(history.length,1);
  for(let i=2;i<110;i++) history = appendHistory(history,read({sampleSequence:i}));
  assert.equal(history.length,100);
  assert.equal(appendHistory(history,read({sampleSequence:2})).length,100);
  history=appendHistory(history,read({bootId:'boot-b'})); assert.equal(history.length,1);
  history=appendHistory(history,read({bootId:'boot-b',sampleSequence:2,sensorStatus:{...sample().sensorStatus,ph:{enabled:true,simulated:false,state:'healthy'}}})); assert.equal(history.length,1);
});
test('local fresh sample wins, stale local falls back to cloud without cross-device selection', () => {
  const local=read(); const cloud=read({lastUpdated:{toMillis:()=>110000},sampleSequence:2},'cloud',110000);
  assert.equal(selectTelemetry(local,cloud,100000),local);
  assert.equal(selectTelemetry(local,cloud,111000),cloud);
  assert.equal(selectTelemetry(null,null,100000),null);
});
test('provenance labels simulation, fallback compensation and unsupported measurements', () => {
  const data=read(); assert.match(sensorNote(data,'ph'),/Simulated/);
  assert.match(sensorNote(data,'tds'),/25/); assert.match(sensorNote(data,'co2'),/Unsupported/);
});
test('chart points preserve missing positions and never coerce null to zero', () => {
  assert.deepEqual(chartPoints([null,0,'4',NaN,5]),[null,0,null,null,5]);
});
test('a reboot at startup clears the previous observation window', () => {
  assert.equal(appendHistory(appendHistory([],read()),read({bootId:'boot-b',sampleSequence:0,sampledUptimeMs:0,sampleAgeMs:null})).length,0);
});
test('alerts exclude stale, unavailable, simulated and fallback-compensated measurements', () => {
  assert.equal(alertEligible(read(),'temperature',100000),true);
  assert.equal(alertEligible(read(),'temperature',111000),false);
  assert.equal(alertEligible(read(),'humidity',100000),false);
  assert.equal(alertEligible(read(),'ph',100000),false);
  assert.equal(alertEligible(read(),'tds',100000),false);
});


test('shared visible channels follow device enablement and user preferences', async () => {
 const { getVisibleSensorKeys } = await import('../src/utils/telemetry.ts');
 const data = read({ sensorStatus: { ...sample().sensorStatus, ph: { enabled: false, simulated: false, state: 'disabled' } } });
 const keys = getVisibleSensorKeys(data, { lightIntensity: false });
 assert.equal(keys.includes('ph'), false);
 assert.equal(keys.includes('lightIntensity'), false);
 assert.equal(keys.includes('tds'), true);
 assert.equal(keys.includes('temperature'), true);
 assert.equal(keys.includes('co2'), false);
 assert.equal(keys.includes('ec'), false);
 assert.deepEqual(getVisibleSensorKeys(data, { enabled: false, tds: true }), getVisibleSensorKeys(data, { tds: true }));
});
