import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateCropStage } from '../src/utils/cropStages.ts';
import { cropPresetOptions, getFarmDateString } from '../src/utils/plantThresholds.ts';

const plantingDate = '2026-01-01';
const dateAt = day => new Date(Date.UTC(2026, 0, day)).toISOString().slice(0, 10);
const estimate = (crop, day, expectedDays) => estimateCropStage({ crop, plantingDate, date: dateAt(day), expectedDays });

test('leaf crops progress from seedling through vegetative to a harvest estimate', () => {
  assert.deepEqual(estimate('Methi', 1), { stage: 'Seedling', day: 1 });
  assert.deepEqual(estimate('Fenugreek', 7), { stage: 'Vegetative', day: 7 });
  assert.deepEqual(estimate('Methi', 30), { stage: 'Harvest Ready', day: 30 });
  assert.deepEqual(estimate('Butterhead Lettuce', 41), { stage: 'Vegetative', day: 41 });
  assert.deepEqual(estimate('Butterhead Lettuce', 42), { stage: 'Harvest Ready', day: 42 });
  assert.deepEqual(estimate('Palak', 32), { stage: 'Harvest Ready', day: 32 });
  for (const { name } of cropPresetOptions) assert.equal(estimate(name, 1).stage, 'Seedling');
});

test('fruiting crops include flower and fruit estimates and keep counting days after the harvest estimate', () => {
  assert.deepEqual(estimate('Tomato', 38), { stage: 'Vegetative', day: 38 });
  assert.deepEqual(estimate('Tomatoes', 39), { stage: 'Flowering', day: 39 });
  assert.deepEqual(estimate('Tomato', 56), { stage: 'Fruiting', day: 56 });
  assert.deepEqual(estimate('Tomato', 86), { stage: 'Harvest Ready', day: 86 });
});

test('a valid grower duration overrides the preset and only estimates custom crops with a duration', () => {
  assert.deepEqual(estimate('Lettuce', 28, 28), { stage: 'Harvest Ready', day: 28 });
  assert.deepEqual(estimate('Custom crop', 15, 70), { stage: 'Vegetative', day: 15 });
  assert.equal(estimate('Custom crop', 15), null);
  assert.equal(estimate('Custom crop', 15, 3.5), null);
  assert.equal(estimate('', 15, 30), null);
  assert.equal(estimate('Lettuce', 1, -3).stage, 'Seedling');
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
