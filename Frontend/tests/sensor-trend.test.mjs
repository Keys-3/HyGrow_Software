import test from 'node:test';
import assert from 'node:assert/strict';
import { plantTrendPoints } from '../src/utils/plantTrendPoints.ts';
import { plantTrendDistribution } from '../src/utils/plantTrendDistribution.ts';
import { createFarmDayStart, nextCalendarDay, plantLogWindow } from '../src/utils/plantLogWindow.ts';
import { recentDashboardHistory } from '../src/utils/dashboardTelemetry.ts';
import { dashboardPageLayout, dashboardSensorRows, mobileReadingHeight, sensorPriority } from '../src/utils/dashboardLayout.ts';

test('pie chart counts measured points with their own target and preserves missing target history', () => {
  const points = [
    { value: 19, range: { min: 20, max: 24 } },
    { value: 20, range: { min: 20, max: 24 } },
    { value: 24, range: { min: 18, max: 23 } },
    { value: 21, range: undefined },
    { value: null, range: { min: 20, max: 24 } },
    { value: NaN, range: { min: 20, max: 24 } },
  ];
  assert.deepEqual(plantTrendDistribution(points, point => point.range),
    { within: 1, below: 1, above: 1, unclassified: 1 });
});

test('dashboard charts discard a two-day browser gap and keep gaps within the recent readings', () => {
  const hour = 3600_000;
  const history = [0, 10_000, 53 * hour, 53 * hour + 10_000, 53 * hour + 90_000].map(sampledUptimeMs => ({
    deviceId: 'board', hardwareId: 'esp', bootId: 'boot', sampledUptimeMs,
    source: 'cloud', uploadIntervalMs: 10_000, readIntervalMs: 2000,
  }));
  const points = recentDashboardHistory(history).map(({ point, breakBefore }) => ({
    timeMs: point.sampledUptimeMs, value: point.sampledUptimeMs === 53 * hour ? 0 : 5, breakBefore,
  }));
  assert.equal(buildSensorTrend(points).durationMs, 90_000);
  assert.deepEqual(buildSensorTrend(points).segments.map(segment => segment.length), [2, 1]);
  assert.equal(buildSensorTrend(points).min, 0);
  assert.equal(recentDashboardHistory([]).length, 0);
  assert.equal(recentDashboardHistory([{ ...history[0] }, { ...history[0], bootId: 'new' }]).length, 1);
});

test('dashboard fills each row and gives larger text room on narrow screens', () => {
  assert.deepEqual(dashboardSensorRows(7, 1380, 16, 1), [4, 3]);
  assert.deepEqual(dashboardSensorRows(7, 1020, 12, 1), [3, 2, 2]);
  assert.deepEqual(dashboardSensorRows(7, 700, 12, 1), [1, 1, 1, 1, 1, 1, 1]);
  assert.deepEqual(dashboardSensorRows(7, 358, 8, 1), [1, 1, 1, 1, 1, 1, 1]);
  assert.deepEqual(dashboardSensorRows(3, 300, 8, 1.4), [1, 1, 1]);
  assert.deepEqual(dashboardSensorRows(7, 1196, 16, 1, true), [4, 3]);
  assert.deepEqual(dashboardSensorRows(8, 940, 12, 1, true), [4, 4]);
  assert.deepEqual(dashboardSensorRows(8, 1040, 16, 1, true), [4, 4]);
  assert.deepEqual(dashboardSensorRows(9, 650, 12, 1, true), [3, 3, 3]);
  assert.deepEqual(dashboardSensorRows(7, 1040, 16, 1.3, true), [3, 2, 2]);
  assert.deepEqual(dashboardSensorRows(0, 700, 12, 1), []);
});

test('Plant Logs uses measured within-day buckets and keeps older daily averages', () => {
  const early = Date.parse('2026-11-28T03:00:00Z');
  const later = Date.parse('2026-11-28T07:00:00Z');
  const afterGap = Date.parse('2026-11-28T16:00:00Z');
  const logs = [
    { id: 'today', dateString: '2026-11-28', readings: { ph: 6.2, temperature: 20 },
      trend: [{ timestamp: early, readings: { ph: 5.8 } }, { timestamp: later, readings: { ph: 6.4 } },
        { timestamp: afterGap, readings: { ph: 6.1 } }] },
    { id: 'old', dateString: '2026-11-27', readings: { ph: 6.1 } },
  ];
  const points = plantTrendPoints(logs, 'ph', true);
  assert.deepEqual(points.map(point => point.value), [6.1, 5.8, 6.4, 6.1]);
  assert.deepEqual(points.map(point => point.breakBefore), [false, false, false, true]);
  assert.deepEqual(plantTrendPoints(logs, 'ph', false).map(point => point.value), [6.1, 6.2]);
  assert.equal(plantTrendPoints(logs, 'temperature', true).at(-1).value, 20);
});

test('crop chart grows from planting day, rolls forward, and honors an earlier anchor', () => {
  assert.deepEqual(plantLogWindow('7d', '2026-12-01', '2026-12-01'), { from: '2026-12-01', to: '2026-12-01' });
  assert.deepEqual(plantLogWindow('7d', '2026-12-03', '2026-12-01'), { from: '2026-12-01', to: '2026-12-03' });
  assert.deepEqual(plantLogWindow('7d', '2026-12-10', '2026-12-01'), { from: '2026-12-04', to: '2026-12-10' });
  assert.deepEqual(plantLogWindow('30d', '2026-12-08', '2026-11-15'), { from: '2026-11-15', to: '2026-12-08' });
  assert.deepEqual(plantLogWindow('365d', '2026-12-08', '2025-10-01'), { from: '2025-10-01', to: '2026-12-08' });
});

test('crop chart places daily averages in the farm time zone and respects shorter daylight saving days', () => {
  const india = createFarmDayStart('Asia/Kolkata');
  const readings = [{ id: 'first', dateString: '2026-12-01', readings: { temperature: 20 } }];
  assert.equal(plantTrendPoints(readings, 'temperature', false, india)[0].time, Date.parse('2026-11-30T18:30:00Z'));
  const newYork = createFarmDayStart('America/New_York');
  assert.equal(newYork(nextCalendarDay('2026-03-08')) - newYork('2026-03-08'), 23 * 3600_000);
});
import { buildSensorTrend, findTrendPointAtX, sensorTrendPath } from '../src/utils/sensorTrend.ts';

test('chart inspection snaps to measured points and leaves the middle of a gap empty', () => {
  const left = [{ x: 20, y: 15 }, { x: 45, y: 35 }];
  const right = [{ x: 140, y: 30 }];
  const segments = [left, right];
  assert.equal(findTrendPointAtX(segments, 9, 16), left[0]);
  assert.equal(findTrendPointAtX(segments, 37, 16), left[1]);
  assert.equal(findTrendPointAtX(segments, 90, 16), undefined);
  assert.equal(findTrendPointAtX(segments, 152, 16), right[0]);
});

test('sensor trends preserve zero, position samples by time, and break at missing readings', () => {
  const trend = buildSensorTrend([
    { timeMs: 1000, value: 0 },
    { timeMs: 2000, value: -2 },
    { timeMs: 3000, value: null },
    { timeMs: 5000, value: 4 },
  ]);

  assert.equal(trend.durationMs, 4000);
  assert.equal(trend.min, -2);
  assert.equal(trend.max, 4);
  assert.deepEqual(trend.segments.map(points => points.map(point => point.x)), [[0, 0.25], [1]]);
});

test('steady recent readings are centered and missing readings produce no points', () => {
  const trend = buildSensorTrend([{ timeMs: 0, value: 0 }, { timeMs: 2000, value: 0 }]);
  assert.deepEqual(trend.segments[0].map(point => point.y), [0.5, 0.5]);
  assert.equal(buildSensorTrend([{ timeMs: 0, value: null }]), null);
});

test('more than twelve real readings remain visible without crossing an observation gap', () => {
  const input = Array.from({ length: 24 }, (_, index) => ({
    timeMs: index * 1000, value: index, breakBefore: index === 20,
  }));

  const trend = buildSensorTrend(input);
  assert.equal(trend.count, 24);
  assert.deepEqual(trend.segments.map(points => points.length), [20, 4]);
  assert.equal(trend.segments[1][0].x, 20 / 23);
});

test('the curve passes through each actual point and cannot generate a new peak', () => {
  const points = [{ x: 0, y: 0.5 }, { x: 0.25, y: 0 }, { x: 1, y: 1 }];
  assert.equal(sensorTrendPath(points, 110, 30, 5), 'M5,15 C17.5,15 17.5,5 30,5 C67.5,5 67.5,25 105,25');
  assert.equal(sensorTrendPath(points.slice(0, 2), 110, 30, 5), 'M5,15 L30,5');
});

test('dashboard puts urgent readings first without shuffling ties or treating startup as a fault', () => {
  const readings = [
    { key: 'air', status: 'normal', value: 21 },
    { key: 'humidity', status: 'warning', value: 74 },
    { key: 'water', status: 'unknown', health: 'error', value: null },
    { key: 'light', status: 'unknown', health: 'waiting', value: null },
    { key: 'ph', status: 'critical', value: 9 },
    { key: 'level', status: 'warning', value: 18 },
  ];
  readings.sort((a, b) => sensorPriority(a) - sensorPriority(b));
  assert.deepEqual(readings.map(item => item.key), ['ph', 'humidity', 'level', 'water', 'air', 'light']);
});

test('phone pages fit three readings, split a pair and limit a single card to two slots', () => {
  assert.deepEqual(dashboardSensorRows(8, 398, 8, 1), Array(8).fill(1));
  for (const n of [4, 5, 6, 7, 8, 9]) {
    const { perPage, pageCount } = dashboardPageLayout(n, 612, 8, 1);
    assert.equal(perPage, 3);
    assert.equal(pageCount, Math.ceil(n / 3));
  }
  assert.equal(mobileReadingHeight(3, 476, 8, true), 136);
  assert.equal(mobileReadingHeight(2, 476, 8, true), 208);
  assert.equal(mobileReadingHeight(1, 476, 8, true), 280);
  assert.equal(mobileReadingHeight(1, 424, 8, false), 280);
  assert.equal(mobileReadingHeight(2, 424, 8, false), 208);
  assert.equal(mobileReadingHeight(1, 0, 8, false), 0);
  assert.equal(dashboardPageLayout(7, 330, 8, 1).perPage, 2);
  assert.equal(dashboardPageLayout(7, 0, 8, 1).pageCount, 1);
});

test('dashboard fits the reading grid to the measured space and keeps short pages reachable', () => {
  assert.deepEqual(dashboardPageLayout(2, 416, 16, 1), { perPage: 2, pageCount: 1, tight: false });
  assert.deepEqual(dashboardPageLayout(3, 320, 8, 1), { perPage: 3, pageCount: 1, tight: true });
  assert.deepEqual(dashboardPageLayout(8, 420, 8, 1), { perPage: 3, pageCount: 3, tight: true });
  assert.equal(dashboardPageLayout(7, 140, 8, 1.3).pageCount, 7);
  assert.equal(dashboardPageLayout(0, 0, 8, 1).pageCount, 1);
});
