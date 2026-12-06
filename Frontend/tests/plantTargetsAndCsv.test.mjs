import test from 'node:test';
import assert from 'node:assert/strict';
import { cropPresetOptions, deviceCropTargetsAt, getCropPresetKey, getPlantTargets, getFarmDateString, validateThresholdPolicy } from '../src/utils/plantThresholds.ts';
import { deviceTargetsAt } from '../../Backend/utils/cropTargets.js';

test('crop choices use the same keys as target presets and accept established crop aliases', () => {
  for (const { key, name } of cropPresetOptions) assert.equal(getCropPresetKey(name), key);
  assert.equal(getCropPresetKey('Hydro Strawberries'), 'strawberry');
  assert.equal(getCropPresetKey('Butterhead Lettuce'), 'lettuce');
  assert.equal(getCropPresetKey('Methi'), 'fenugreek');
  assert.equal(getCropPresetKey('Custom amaranth'), undefined);
  assert.equal(getCropPresetKey('Peppermint'), undefined);
});
import { applySensorSetThresholds } from '../src/utils/sensorSets.ts';

test('manual sensor-set edits apply to the selected set in both periods', () => {
  const first = { id: 'set-1', name: 'Lettuce', deviceId: 'board-1', thresholds: {} };
  const other = { id: 'set-2', name: 'Lettuce', deviceId: 'board-2', thresholds: {} };
  const range = { min: 17, max: 27 };
  const updated = applySensorSetThresholds(first, { temperature: range });
  for (const when of [new Date('2026-11-29T05:00:00Z'), new Date('2026-11-29T18:00:00Z')]) {
    assert.deepEqual(getPlantTargets(updated, when).thresholds.temperature, range);
    assert.notDeepEqual(getPlantTargets(other, when).thresholds.temperature, range);
  }
});
import { evaluateSetAlerts } from '../src/utils/sensorSets.ts';
import { cleanFirestorePayload } from '../src/utils/firestorePayload.ts';
import { buildPlantLogCsv } from '../src/utils/plantLogCsv.ts';
import { createEmptyDailyAccumulator, addReadingToDailyAccumulator, computeDailyAveragesFromAccumulator, buildDailyLogFirestorePayload } from '../src/utils/dailySensorAveraging.ts';
const day = new Date('2026-11-25T06:30:00Z');
const night = new Date('2026-11-25T17:30:00Z');
test('legacy paired schedules use crop night ranges for active sensors and retain shared measurements', () => {
  const targets = {
    temperature: { min: 24, max: 29 },
    lightIntensity: { min: 1200, max: 8000 },
    ph: { min: 5.3, max: 6.9 },
    waterLevel: { min: 50, max: 80, warningMin: 35, warningMax: 95 },
  };
  for (const crop of ['Methi', 'Tomatoes', 'Custom amaranth']) {
    const legacy = { crop, timeZone: 'Asia/Kolkata', targets };
    const client = deviceCropTargetsAt(legacy, night);
    const { night: preset } = getPlantTargets({ crop }, night);
    assert.deepEqual(client.thresholds, {
      temperature: preset.temperature, lightIntensity: preset.lightIntensity, ph: targets.ph,
      waterLevel: { min: 50, max: 100, warningMin: 35, warningMax: 100 },
    });
    assert.equal(client.day.lightIntensity.max, 3500);
    assert.deepEqual(client.day.temperature, targets.temperature);
    for (const nightTargets of [undefined, {}, { temperature: targets.temperature, ph: { min: 5.9, max: 6 } }]) {
      const board = { activeCrop: crop, timeZone: legacy.timeZone, activeTargets: targets, activeNightTargets: nightTargets };
      assert.deepEqual(deviceTargetsAt(board, day.getTime()), deviceCropTargetsAt({ ...legacy, nightTargets }, day).thresholds);
      const resolved = deviceCropTargetsAt({ ...legacy, nightTargets }, night).thresholds;
      assert.deepEqual(deviceTargetsAt(board, night.getTime()), resolved);
      if (nightTargets) assert.deepEqual(resolved, nightTargets);
    }
  }
});

test('crop identity wins over old set labels and category, with distinct day and night targets', () => {
  const methi = getPlantTargets({ name: 'Fenugreek', category: 'Fruiting vegetables' }, day);
  assert.equal(methi.cropKey, 'fenugreek'); assert.equal(methi.period, 'day');
  const tomato = getPlantTargets({ name: 'Methi sensor set', crop: 'Tomato' }, day);
  assert.equal(getPlantTargets({ name: 'Basil', variety: 'Fenugreek' }, day).cropKey, 'basil');
  assert.equal(tomato.cropKey, 'tomato'); assert.notDeepEqual(methi.thresholds.tds, tomato.thresholds.tds);
  const dark = getPlantTargets({ crop: 'Methi' }, night);
  assert.equal(dark.period, 'night'); assert.equal(dark.thresholds.lightIntensity.min, 0);
  assert.ok(dark.thresholds.temperature.max < methi.thresholds.temperature.max);
  assert.equal(getPlantTargets({ name: 'Unknown', category: 'Herbs' }, day).cropKey, 'category');
  assert.notDeepEqual(getPlantTargets({ category: 'Herbs' }, day).day, getPlantTargets({ category: 'Leafy Greens' }, day).day);
});
test('alerts switch at the farm schedule and do not warn about normal darkness at night', () => {
  const set = { id: 'one', name: 'Methi set', crop: 'Methi' };
  const reading = { temperature: 24, lightIntensity: 0 };
  assert.ok(evaluateSetAlerts(reading, set, day).some(alert => alert.sensorKey === 'lightIntensity'));
  const nightAlerts = evaluateSetAlerts(reading, set, night);
  assert.ok(!nightAlerts.some(alert => alert.sensorKey === 'lightIntensity'));
  assert.ok(nightAlerts.some(alert => alert.sensorKey === 'temperature'));
});
test('manual ranges, overnight day schedules, farm timezone and midnight boundaries are respected', () => {
  const policy = { mode: 'manual', dayStartHour: 18, nightStartHour: 6, timeZone: 'UTC', day: { temperature: { min: 0, max: 30 } }, night: { temperature: { min: 10, max: 20 } } };
  validateThresholdPolicy(policy);
  assert.equal(getPlantTargets({ thresholdPolicy: policy }, night).period, 'night');
  assert.equal(getPlantTargets({ thresholdPolicy: policy }, new Date('2026-11-25T20:00Z')).thresholds.temperature.min, 0);
  assert.equal(getFarmDateString(new Date('2026-11-25T20:00Z')), '2026-11-26');
  assert.throws(() => validateThresholdPolicy({ ...policy, day: { temperature: { min: 40, max: 30 } } }), /minimum/);
  assert.throws(() => validateThresholdPolicy({ ...policy, nightStartHour: 18 }), /different/);
});
test('daily records retain separate day/night readings and evaluate compliance when each sample was measured', () => {
  const plant = { name: 'Methi' };
  let acc = createEmptyDailyAccumulator('2026-11-25', { plantId: 'methi' });
  acc = addReadingToDailyAccumulator(acc, { temperature: 24, lightIntensity: 3500 }, day.toISOString(), getPlantTargets(plant, day));
  acc = addReadingToDailyAccumulator(acc, { temperature: 20, lightIntensity: 0 }, night.toISOString(), getPlantTargets(plant, night));
  const record = computeDailyAveragesFromAccumulator(acc, { userId: 'farmer' });
  assert.equal(record.periodAverages.day.readings.temperature, 24);
  assert.equal(record.periodAverages.night.readings.temperature, 20);
  assert.equal(record.periodAverages.night.readings.lightIntensity, 0);
  assert.equal(record.compliancePercent, 100); assert.equal(record.isOptimal, true);
  assert.ok(buildDailyLogFirestorePayload(record).periodAverages.day);
});
test('sync sanitizes missing optional fields without stripping server timestamp objects or real zero values', () => {
  class ServerTimestamp { constructor() { this.value = 'SERVER'; } }
  const marker = new ServerTimestamp();
  const cleaned = cleanFirestorePayload({ zoneId: undefined, thresholdPolicy: { day: undefined, hour: 0 }, photos: [{ imageUrl: 'hygrow-photo:farmer/photo', optional: undefined }], updatedAt: marker });
  assert.equal('zoneId' in cleaned, false); assert.equal('day' in cleaned.thresholdPolicy, false);
  assert.equal(cleaned.thresholdPolicy.hour, 0); assert.equal(cleaned.updatedAt, marker);
  assert.equal('optional' in cleaned.photos[0], false);
});
test('CSV includes readable photo links, quotes correctly, and preserves missing sensors', () => {
  const uri = 'hygrow-photo:farmer/photo';
  const notes = 'Healthy, "green" leaves\nDay two';
  const csv = buildPlantLogCsv({ id: 'methi', name: '=unsafe', category: 'Herbs' }, [{ readings: { temperature: 0, waterLevel: null, lightIntensity: 0 }, notes, sampleCount: 2, photos: [{ id: 'photo', imageUrl: uri }], periodAverages: { night: { readings: { temperature: 20 } } } }], { [uri]: 'photos/1_methi.jpg' });
  assert.equal(csv.charCodeAt(0), 0xfeff); assert.ok(csv.includes('\r\n'));
  const cells = [...csv.matchAll(/"((?:[^"]|"")*)"(?:,|\r\n|$)/g)].map(match => match[1].replace(/""/g, '"'));
  const count = cells.length / 2; const field = (name) => cells[count + cells.indexOf(name)];
  assert.equal(field('PlantName'), "'=unsafe"); assert.equal(field('AirTemp_C'), '0');
  assert.equal(field('WaterLevel_Pct'), ''); assert.equal(field('Light_Lux'), '0'); assert.equal(cells.includes('EC_mS'), false);
  assert.equal(field('PhotoLinks'), 'photos/1_methi.jpg');
  assert.equal(field('PhotoGallery'), 'photos.html');
  assert.ok(!csv.includes('base64'));
  assert.ok(!csv.includes('hygrow-photo:'));
  assert.equal(field('Notes'), notes);
});

test('CSV omits disabled sensor columns, target ranges, and period averages', () => {
  const readings = { temperature: 0, ph: 6.37, ec: 4.38 };
  const log = { readings, compliancePercent: 27, thresholdContext: { thresholds: { temperature: { min: 0, max: 30 }, ph: { min: 6.33, max: 6.44 }, ec: { min: 4.28, max: 5.19 } } }, periodAverages: { day: { readings }, night: { readings } } };
  const csv = buildPlantLogCsv({ id: 'plant', name: 'Methi' }, [log], {}, ['temperature']);
  assert.ok(csv.includes('"AirTemp_C"'));
  for (const absent of ['"pH"', 'EC_mS', '6.37', '6.33', '4.38', '4.28', 'OptimalStatus', 'CompliancePercent']) {
    assert.ok(!csv.includes(absent), `CSV leaked ${absent}`);
  }
  assert.ok(csv.includes('""temperature"":0'));
  const noSensors = buildPlantLogCsv({ id: 'plant', name: 'Methi' }, [log], {}, []);
  assert.ok(noSensors.includes('"PlantName"'));
  for (const absent of ['AirTemp_C', 'AppliedTargets_JSON', 'DayAverages_JSON', 'SampleCount']) {
    assert.ok(!noSensors.includes(absent));
  }
});
