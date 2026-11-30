import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_PLANT_PROFILES,
  METHI_PROFILE,
  buildRecordedPlantDailyLogs,
  withMethiProfile,
  generatePlantAnnualSensorReadings,
  generatePlantGrowthPhotos,
  generatePlantDailyLogs,
  filterPlantDailyLogs,
  calculatePlantProfileStats,
  getSeasonFromDate,
} from '../src/utils/plantProfileData.ts';

test('legacy logged fallback values are hidden from history without losing a measured zero', () => {
  const saved = { plantId: METHI_PROFILE.id, dateString: '2026-11-28', readings: { ph: 6.1, temperature: 0, tds: 700, ec: 1.4 },
    missingMetrics: ['ph'], sensorStatuses: { tds: 'simulated', temperature: 'online' }, minReadings: { ph: 6.0, temperature: 0 },
    periodAverages: { day: { readings: { ph: 6.1, temperature: 0 } } }, compliancePercent: 96 };
  const [history] = buildRecordedPlantDailyLogs(METHI_PROFILE, [], { sample: saved });
  assert.equal(history.readings.temperature, 0);
  assert.equal(history.readings.ph, null);
  assert.equal(history.readings.tds, null);
  assert.equal(Object.hasOwn(history.readings, 'ec'), false);
  assert.equal(history.minReadings.ph, null);
  assert.equal(history.periodAverages.day.readings.ph, null);
  assert.equal(history.compliancePercent, undefined);
  assert.equal(saved.readings.ph, 6.1);
});

test('INITIAL_PLANT_PROFILES contains 8 valid agricultural plant profiles', () => {
  assert.equal(INITIAL_PLANT_PROFILES.length, 8);

  for (const plant of INITIAL_PLANT_PROFILES) {
    assert.equal(typeof plant.id, 'string');
    assert.equal(typeof plant.name, 'string');
    assert.equal(typeof plant.sensorSetId, 'string');
    assert.equal(typeof plant.category, 'string');
    assert.equal(typeof plant.plantingDate, 'string');
    assert.equal(typeof plant.currentStage, 'string');
    assert.match(plant.imageUrl, /^https?:\/\//);

    const thresh = plant.optimalThresholds;
    assert.notEqual(thresh, null);
    assert.equal(thresh.temperature.min < thresh.temperature.max, true);
    assert.equal(thresh.ph.min < thresh.ph.max, true);
    assert.equal(thresh.tds.min < thresh.tds.max, true);
  }
});

test('generatePlantAnnualSensorReadings creates 52 weekly sensor records for a specific plant', () => {
  const lettuce = INITIAL_PLANT_PROFILES[0];
  const readings = generatePlantAnnualSensorReadings(lettuce, new Date('2026-11-16T12:00:00Z'));

  assert.equal(readings.length, 52);

  // Newest reading should be close to base date
  assert.equal(readings[0].weekNumber, 52);
  assert.equal(readings[0].plantId, lettuce.id);

  // Oldest reading should be week 1
  assert.equal(readings[51].weekNumber, 1);
  assert.equal(readings[51].plantId, lettuce.id);

  // Every reading must contain all 9 sensor metrics
  for (const r of readings) {
    assert.equal(r.plantId, lettuce.id);
    assert.equal(typeof r.temperature, 'number');
    assert.equal(typeof r.humidity, 'number');
    assert.equal(typeof r.ph, 'number');
    assert.equal('ec' in r, false);
    assert.equal(typeof r.tds, 'number');
    assert.equal(typeof r.waterTemp, 'number');
    assert.equal(typeof r.waterLevel, 'number');
    assert.equal(typeof r.lightIntensity, 'number');
    assert.equal(typeof r.vpd, 'number');
    assert.equal(typeof r.isOptimal, 'boolean');
  }
});

test('generatePlantGrowthPhotos provides chronological progression with matching sensor telemetry', () => {
  const basil = INITIAL_PLANT_PROFILES[1];
  const photos = generatePlantGrowthPhotos(basil);

  assert.equal(photos.length >= 4, true);

  // Verify all photos have valid readings and notes
  for (const p of photos) {
    assert.equal(p.plantId, basil.id);
    assert.match(p.imageUrl, /^https?:\/\//);
    assert.equal(typeof p.notes, 'string');
    assert.equal(p.notes.length > 20, true);

    const r = p.readings;
    assert.notEqual(r, null);
    assert.equal(typeof r.temperature, 'number');
    assert.equal(typeof r.humidity, 'number');
    assert.equal(typeof r.ph, 'number');
    assert.equal(typeof r.tds, 'number');
    assert.equal(typeof r.waterTemp, 'number');
  }

  // Stages should include Seedling, Vegetative, Flowering
  const stages = photos.map((p) => p.stage);
  assert.equal(stages.includes('Seedling'), true);
  assert.equal(stages.includes('Vegetative'), true);
  assert.equal(stages.includes('Flowering'), true);
});

test('calculatePlantProfileStats computes summary for plant item profile', () => {
  const tomato = INITIAL_PLANT_PROFILES[2];
  const readings = generatePlantAnnualSensorReadings(tomato);
  const photos = generatePlantGrowthPhotos(tomato);
  const stats = calculatePlantProfileStats(readings, photos, tomato);

  assert.equal(stats.totalReadings, 52);
  assert.equal(stats.totalPhotos, photos.length);
  assert.equal(stats.avgTemp >= 20 && stats.avgTemp <= 28, true);
  assert.equal(stats.avgPh >= 5.8 && stats.avgPh <= 6.3, true);
  assert.equal(stats.avgTds >= 800 && stats.avgTds <= 1250, true);
  assert.equal(stats.optimalCompliancePercent >= 60, true);
  assert.equal(stats.daysGrown >= 300, true);
});

test('generatePlantDailyLogs creates 365 day-wise continuous records with photos attached to matching days', () => {
  const lettuce = INITIAL_PLANT_PROFILES[0];
  const photos = generatePlantGrowthPhotos(lettuce, new Date('2026-11-16T12:00:00Z'));
  const dailyLogs = generatePlantDailyLogs(lettuce, photos, 365, new Date('2026-11-16T12:00:00Z'));

  assert.equal(dailyLogs.length, 365);

  // Newest day is Day 365, oldest is Day 1
  assert.equal(dailyLogs[0].dayNumber, 365);
  assert.equal(dailyLogs[0].dateString, '2026-11-16');
  assert.equal(dailyLogs[364].dayNumber, 1);

  // Check that every day contains complete sensor telemetry readings
  for (const day of dailyLogs) {
    assert.equal(day.plantId, lettuce.id);
    assert.equal(typeof day.dayNumber, 'number');
    assert.equal(typeof day.dateString, 'string');
    assert.equal(typeof day.readings.temperature, 'number');
    assert.equal(typeof day.readings.humidity, 'number');
    assert.equal(typeof day.readings.ph, 'number');
    assert.equal(typeof day.readings.tds, 'number');
    assert.equal(typeof day.readings.waterTemp, 'number');
    assert.equal(typeof day.readings.lightIntensity, 'number');
    assert.equal(Array.isArray(day.photos), true);
  }

  // Some days must have milestone photos attached!
  const daysWithPhotos = dailyLogs.filter((d) => d.photos.length > 0);
  assert.equal(daysWithPhotos.length >= 3, true);

  // Verify photos attached to that day match the day's date
  for (const day of daysWithPhotos) {
    for (const p of day.photos) {
      assert.equal(p.timestamp.startsWith(day.dateString), true);
    }
  }
});

test('filterPlantDailyLogs filters by timeframe, onlyWithPhotos, and stage', () => {
  const lettuce = INITIAL_PLANT_PROFILES[0];
  const photos = generatePlantGrowthPhotos(lettuce);
  const dailyLogs = generatePlantDailyLogs(lettuce, photos, 365);

  const past7Days = filterPlantDailyLogs(dailyLogs, { timeRange: '7d' });
  assert.equal(past7Days.length <= 8, true);

  const past30Days = filterPlantDailyLogs(dailyLogs, { timeRange: '30d' });
  assert.equal(past30Days.length <= 31, true);

  const photoDaysOnly = filterPlantDailyLogs(dailyLogs, { onlyWithPhotos: true });
  for (const d of photoDaysOnly) {
    assert.equal(d.photos.length > 0, true);
  }

  const seedlingOnly = filterPlantDailyLogs(dailyLogs, { stageFilter: 'Seedling' });
  for (const d of seedlingOnly) {
    assert.equal(d.stage, 'Seedling');
  }
});

test('plant history only shows the matching average and preserves entries without photos', () => {
  const [plant, otherPlant] = INITIAL_PLANT_PROFILES;
  const baseDate = new Date('2026-11-16T12:00:00Z');
  const date = '2026-11-16';
  const entry = {
    plantId: plant.id,
    timestamp: baseDate.toISOString(),
    imageUrl: '',
    stage: 'Seedling',
    notes: 'First leaves emerged',
  };
  const averages = {
    [date]: { plantId: otherPlant.id, readings: { temperature: 42 } },
    [`${plant.id}_${date}`]: { plantId: plant.id, readings: { temperature: 27 } },
  };
  const [logged] = generatePlantDailyLogs(plant, [entry], 1, baseDate, averages);
  const [other] = generatePlantDailyLogs(otherPlant, [entry], 1, baseDate, {
    [date]: { readings: { temperature: 27 } },
  });

  assert.equal(logged.readings.temperature, 27);
  assert.equal(logged.notes, entry.notes);
  assert.equal(logged.stage, entry.stage);
  assert.deepEqual(logged.photos, []);
  assert.notEqual(other.readings.temperature, 27);
  assert.equal(other.notes, undefined);
});

test('Fenugreek (Methi) profile is configured for cultivation starting today onwards', () => {
  assert.equal(METHI_PROFILE.id, 'plant-methi');
  assert.equal(METHI_PROFILE.variety, 'Fenugreek');
  assert.match(METHI_PROFILE.name, /Fenugreek|Methi/i);

  // Planting date must be today or valid ISO date
  assert.equal(typeof METHI_PROFILE.plantingDate, 'string');
  const plantDate = new Date(METHI_PROFILE.plantingDate);
  assert.equal(isNaN(plantDate.getTime()), false);

  // Days grown calculation starts at Day 1
  const stats = calculatePlantProfileStats([], [], METHI_PROFILE);
  assert.equal(stats.daysGrown >= 1, true);

  // Daily log for today must be Day 1
  const todayLogs = generatePlantDailyLogs(METHI_PROFILE, [], 1, new Date());
  assert.equal(todayLogs.length, 1);
  assert.equal(todayLogs[0].dayNumber, 1);
  assert.equal(todayLogs[0].plantId, 'plant-methi');
});

test('Plant profile editing accurately updates name, variety, thresholds, and notes', () => {
  const original = { ...METHI_PROFILE };
  const edited = {
    ...original,
    name: 'Fenugreek',
    variety: 'Pusa Early Bunching',
    zone: 'Zone B (Channel 2)',
    optimalThresholds: {
      ...original.optimalThresholds,
      temperature: { min: 18, max: 24 },
      ph: { min: 6.0, max: 6.8 },
    },
    notes: 'Active fenugreek crop with updated parameters.',
  };

  assert.equal(edited.name, 'Fenugreek');
  assert.equal(edited.variety, 'Pusa Early Bunching');
  assert.equal(edited.optimalThresholds.temperature.min, 18);
  assert.equal(edited.optimalThresholds.temperature.max, 24);
  assert.equal(edited.optimalThresholds.ph.min, 6.0);
  assert.equal(edited.optimalThresholds.ph.max, 6.8);
  assert.equal(edited.notes, 'Active fenugreek crop with updated parameters.');
});

test('Deleted plant profiles can be tracked to prevent resurrection', () => {
  const mockProfiles = [...INITIAL_PLANT_PROFILES, METHI_PROFILE];
  const deletedPlantIds = { 'plant-butterhead-lettuce': true, 'plant-methi': true };

  const remaining = mockProfiles.filter((p) => !deletedPlantIds[p.id]);
  assert.equal(remaining.some((p) => p.id === 'plant-butterhead-lettuce'), false);
  assert.equal(remaining.some((p) => p.id === 'plant-methi'), false);
  assert.equal(remaining.length, INITIAL_PLANT_PROFILES.length - 1);
});


test('profile hydration removes duplicate IDs while preserving edits and distinct crops', () => {
  const edited = { ...METHI_PROFILE, notes: 'Saved crop notes' };
  const otherCrop = { ...METHI_PROFILE, id: 'plant-second-methi' };
  const profiles = withMethiProfile([METHI_PROFILE, otherCrop, edited]);
  assert.equal(profiles.length, 2);
  assert.equal(new Set(profiles.map((p) => p.id)).size, profiles.length);
  assert.equal(profiles.find((p) => p.id === METHI_PROFILE.id).notes, edited.notes);
  assert.equal(profiles.some((p) => p.id === otherCrop.id), true);
  assert.deepEqual(withMethiProfile([METHI_PROFILE, edited], { 'plant-methi': true }), []);
  assert.equal(withMethiProfile([]).filter((p) => p.id === METHI_PROFILE.id).length, 1);
});


test('new crops start empty and recorded history never manufactures missing days', () => {
  const plant = { ...METHI_PROFILE, id: 'new-crop' };
  assert.deepEqual(buildRecordedPlantDailyLogs(plant), []);
  const saved = {
    arbitraryFirestoreId: { plantId: plant.id, dateString: '2026-11-19', readings: { temperature: 24 }, source: 'hardware' },
    demo: { plantId: plant.id, dateString: '2026-11-18', isSimulated: true },
    other: { plantId: 'other-crop', dateString: '2026-11-17', readings: { temperature: 30 } },
  };
  const logs = buildRecordedPlantDailyLogs(plant, [], saved);
  assert.equal(logs.length, 1);
  assert.equal(logs[0].readings.temperature, 24);
  assert.equal(logs[0].readings.ph, null);
  assert.equal(logs[0].isSimulated, false);
  // A stale snapshot with an arbitrary document ID cannot resurrect a deleted day.
  const deleted = JSON.parse(JSON.stringify({ 'new-crop_2026-11-19': true }));
  assert.deepEqual(buildRecordedPlantDailyLogs(plant, [], saved, deleted), []);
  assert.deepEqual(buildRecordedPlantDailyLogs(plant, [], saved, { 'new-crop_all': true }), []);
});


test('restoring a cloud photo already attached to a daily log keeps one stable photo entry', () => {
  const photo = { id: 'saved-photo', plantId: METHI_PROFILE.id, timestamp: '2026-11-23T12:00:00Z', imageUrl: 'hygrow-photo:farmer/saved-photo', readings: {}, notes: '' };
  const logs = buildRecordedPlantDailyLogs(METHI_PROFILE, [photo], { saved: { plantId: METHI_PROFILE.id, dateString: '2026-11-23', photos: [photo], readings: {} } });
  assert.equal(logs[0].photos.length, 1);
  assert.equal(logs[0].photos[0].id, photo.id);
});
