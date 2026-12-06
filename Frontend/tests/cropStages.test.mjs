import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { estimateStageFields } from '../../Backend/utils/cropStages.js';
import { estimateCropStage } from '../src/utils/cropStages.ts';
import { cropPresetOptions, getFarmDateString, getPlantTargets } from '../src/utils/plantThresholds.ts';

const plantingDate = '2026-01-01';
const dateAt = day => new Date(Date.UTC(2026, 0, day)).toISOString().slice(0, 10);
const estimate = (crop, day, expectedDays) => estimateCropStage({ crop, plantingDate, date: dateAt(day), expectedDays });

test('leaf crops have crop-specific stages and a cut or harvest window', () => {
  assert.deepEqual([1, 6, 10, 15, 21, 60].map(day => estimate('Methi', day).stage),
    ['Germination', 'Seedling', 'Leaf development', 'Leaf expansion', 'First cut window', 'First cut window']);
  assert.equal(estimate('Butterhead Lettuce', 21).stage, 'Rosette growth');
  assert.equal(estimate('Palak', 32).stage, 'Baby-leaf harvest window');
  assert.equal(estimate('Babui Tulsi', 23).stage, 'Branching');
  assert.equal(estimate('Strawberry', 1).stage, 'Transplant establishment');
  assert.equal(estimate('Hara Dhania', 40).stage, 'First cut window');
});

test('fruit crops distinguish flowering, fruit set, development and ripening', () => {
  assert.equal(estimate('Tamatar', 37).stage, 'Vegetative growth');
  assert.equal(estimate('Tomatoes', 38).stage, 'Flowering');
  assert.equal(estimate('Tomato', 46).stage, 'Fruit set');
  assert.equal(estimate('Tomato', 60).stage, 'Fruit development');
  assert.equal(estimate('Tomato', 72).stage, 'Ripening');
  assert.equal(estimate('Tomato', 86).stage, 'Harvest window');
  assert.equal(estimate('Kheera', 15).stage, 'Vine growth');
});

test('a valid grower duration overrides the preset and custom crops require a duration', () => {
  assert.equal(estimate('Lettuce', 28, 28).stage, 'Harvest window');
  assert.equal(estimate('Custom crop', 15, 70).stage, 'Early growth');
  assert.equal(estimate('Custom crop', 15), null);
  assert.equal(estimate('Custom crop', 15, 3.5), null);
  assert.equal(estimate('', 15, 30), null);
  assert.equal(estimate('Lettuce', 1, -3).stage, 'Germination');
});

test('the deployed front and back catalogs agree, and every crop has a photo choice, stages, and eight complete sensor ranges', () => {
  assert.equal(readFileSync(new URL('../src/utils/cropProfiles.json', import.meta.url), 'utf8'),
    readFileSync(new URL('../../Backend/utils/cropProfiles.json', import.meta.url), 'utf8'));
  assert.equal(cropPresetOptions.length, 12);
  for (const { name } of cropPresetOptions) {
    assert.match(name, /\([^()]+\)$/);
    for (const day of [1, 6, 12, 20, 33, 55, 100]) {
      const app = estimate(name, day);
      const server = estimateStageFields({ crop: name, plantingDate }, dateAt(day));
      assert.deepEqual(server, { stage: app.stage, stageDay: app.day, stageSource: 'estimated' });
    }
    const targets = getPlantTargets({ crop: name });
    const fields = ['humidity', 'lightIntensity', 'ph', 'tds', 'temperature', 'vpd', 'waterLevel', 'waterTemp'];
    for (const period of [targets.day, targets.night]) {
      assert.deepEqual(Object.keys(period).sort(), fields);
      for (const { min, max, warningMin, warningMax } of Object.values(period)) {
        assert.ok(warningMin <= min && min <= max && max <= warningMax);
      }
      assert.equal(period.waterLevel.warningMax, 100);
      assert.equal(period.waterLevel.max, 100);
    }
    assert.equal(targets.day.lightIntensity.warningMax, 3500);
    assert.equal(targets.night.lightIntensity.warningMin, 0);
  }
});

test('uses civil calendar dates across leap days, farm midnight and DST and rejects invalid or pre-planting dates', () => {
  assert.equal(estimateCropStage({ crop: 'Methi', plantingDate: '2028-02-28', date: '2028-03-01' }).day, 3);
  const before = getFarmDateString(new Date('2026-11-30T18:29:00Z'), 'Asia/Kolkata');
  const after = getFarmDateString(new Date('2026-11-30T18:31:00Z'), 'Asia/Kolkata');
  assert.equal(estimateCropStage({ crop: 'Methi', plantingDate: before, date: after }).day, 2);
  assert.equal(estimateCropStage({ crop: 'Methi', plantingDate: '2026-03-08', date: '2026-03-09' }).day, 2);
  for (const input of [
    { plantingDate: '2026-02-30', date: '2026-03-01' },
    { plantingDate, date: '2025-12-31' },
    { plantingDate, date: '2026-01-02T12:00:00Z' },
    { plantingDate: undefined, date: '2026-01-02' },
  ]) assert.equal(estimateCropStage({ crop: 'Methi', ...input }), null);
});
