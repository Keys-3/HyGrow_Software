/**
 * HyGrow - Daily Sensor Averaging & Data Accumulation Utility
 * Continuously aggregates sensor telemetry throughout the day, computes
 * daily averages, and packages records for Firestore cloud storage.
 */

import type { Telemetry } from './telemetry';
import type { PlantLogReading } from './plantLogUtils';
import type { PlantDailyLogRecord } from './plantProfileData';
import { SENSOR_CHANNELS, type SensorChannel } from './sensorPreferences.ts';

const dailyChannels = Object.keys(SENSOR_CHANNELS) as SensorChannel[];
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const mapReadings = <T>(value: (key: SensorChannel) => T) =>
  Object.fromEntries(dailyChannels.map(key => [key, value(key)])) as Record<SensorChannel, T>;
export type DailySensorAverages = Record<SensorChannel, number | null>;

export const hasDailySensorReadings = (readings?: Partial<DailySensorAverages>) =>
  dailyChannels.some(key => finite(readings?.[key]));

const currentReadings = (readings?: Partial<DailySensorAverages>) =>
  mapReadings(key => finite(readings?.[key]) ? readings[key]! : null);

function currentTargetContext(context: any) {
  if (!context) return context;
  const result = { ...context };
  for (const field of ['thresholds', 'day', 'night']) {
    if (context[field]) result[field] = Object.fromEntries(dailyChannels.filter(key => context[field][key] != null)
      .map(key => [key, context[field][key]]));
  }
  return result;
}

export interface DailySensorAccumulator {
  periods?: Partial<Record<'day' | 'night', DailySensorAccumulator>>;
  targetContext?: any;
  compliance?: { samples: number; optimalSamples: number };
  metricCounts?: Partial<Record<keyof DailySensorAverages, number>>;
  dateString: string; // 'YYYY-MM-DD'
  plantId?: string;
  plantName?: string;
  zone?: string;
  deviceId?: string;
  sampleCount: number;
  firstSampleAt: string;
  lastSampleAt: string;
  sums: Record<SensorChannel, number>;
  mins: Record<SensorChannel, number>;
  maxs: Record<SensorChannel, number>;
}

function measurementCount(acc: DailySensorAccumulator, key: SensorChannel) {
  if (acc.metricCounts) return acc.metricCounts[key] ?? 0;
  // Older caches used initial min/max sentinels instead of counting each channel.
  const min = acc.mins[key];
  const max = acc.maxs[key];
  return finite(min) && finite(max) && min <= max ? acc.sampleCount : 0;
}

export interface DailySensorLogRecord {
  periodAverages?: Partial<Record<'day' | 'night', DailySensorLogRecord>>;
  compliancePercent?: number;
  thresholdContext?: any;
  id: string; // e.g. "daily-2026-11-18" or "daily-plant-butterhead-lettuce-2026-11-18"
  dateString: string; // "YYYY-MM-DD"
  formattedDate: string; // "Nov 18, 2026"
  timestamp: string; // ISO
  plantId?: string;
  plantName?: string;
  zone?: string;
  deviceId?: string;
  userId?: string;
  userEmail?: string;
  sampleCount: number;
  isAutomatedDailyAvg: boolean;
  isFirestoreSynced: boolean;
  syncedAt?: string;
  readings: DailySensorAverages;
  minReadings: DailySensorAverages;
  maxReadings: DailySensorAverages;
  isOptimal: boolean;
  notes?: string;
}

/**
 * Format a Date to YYYY-MM-DD in local time
 */
export function getLocalDateString(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Format a Date to human-readable string: e.g. "Nov 18, 2026"
 */
export function formatReadableDate(date: Date = new Date()): string {
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/**
 * Initialize a blank accumulator for a specific date
 */
export function createEmptyDailyAccumulator(
  dateString: string,
  options: {
    plantId?: string;
    plantName?: string;
    zone?: string;
    deviceId?: string;
  } = {}
): DailySensorAccumulator {
  return {
    dateString,
    plantId: options.plantId,
    plantName: options.plantName,
    zone: options.zone,
    deviceId: options.deviceId,
    sampleCount: 0,
    firstSampleAt: new Date().toISOString(),
    lastSampleAt: new Date().toISOString(),
    sums: mapReadings(() => 0),
    mins: mapReadings(() => 0),
    maxs: mapReadings(() => 0),
    metricCounts: {},
  };
}

/**
 * Add a sensor telemetry reading to the daily accumulator and update sums, mins, and maxs
 */
export function addReadingToDailyAccumulator(
  acc: DailySensorAccumulator,
  telemetry: Telemetry | Partial<PlantLogReading>,
  sampleTimestamp: string = new Date().toISOString(),
  context?: { period: 'day' | 'night'; thresholds: Record<string, { min: number; max: number }>; [key: string]: any }
): DailySensorAccumulator {
  if (!hasDailySensorReadings(telemetry)) return acc;
  const countFor = (key: SensorChannel) => measurementCount(acc, key);
  const updated: DailySensorAccumulator = {
    ...acc,
    metricCounts: mapReadings(countFor),
    sums: mapReadings(key => acc.sums[key] ?? 0),
    mins: mapReadings(key => acc.mins[key] ?? 0),
    maxs: mapReadings(key => acc.maxs[key] ?? 0),
    sampleCount: acc.sampleCount + 1,
    firstSampleAt: acc.sampleCount === 0 ? sampleTimestamp : acc.firstSampleAt,
    lastSampleAt: sampleTimestamp,
  };
  for (const key of dailyChannels) {
    const value = telemetry[key];
    if (!finite(value)) continue;
    const previousCount = countFor(key);
    updated.metricCounts![key] = previousCount + 1;
    updated.sums[key] += value;
    updated.mins[key] = previousCount ? Math.min(acc.mins[key] ?? value, value) : value;
    updated.maxs[key] = previousCount ? Math.max(acc.maxs[key] ?? value, value) : value;
  }
  if (context) {
    const period = acc.periods?.[context.period] || createEmptyDailyAccumulator(acc.dateString, { plantId: acc.plantId, plantName: acc.plantName, zone: acc.zone, deviceId: acc.deviceId });
    const measured = dailyChannels.filter(key => context.thresholds[key] && finite(telemetry[key]));
    const optimal = measured.length > 0 && measured.every(key => {
      const limits = context.thresholds[key];
      return telemetry[key]! >= limits.min && telemetry[key]! <= limits.max;
    });
    const compliance = { samples: (acc.compliance?.samples || 0) + 1, optimalSamples: (acc.compliance?.optimalSamples || 0) + (optimal ? 1 : 0) };
    const targetContext = currentTargetContext(context);
    updated.periods = { ...acc.periods, [context.period]: { ...addReadingToDailyAccumulator(period, telemetry, sampleTimestamp), targetContext, compliance: { samples: (period.compliance?.samples || 0) + 1, optimalSamples: (period.compliance?.optimalSamples || 0) + (optimal ? 1 : 0) } } };
    updated.targetContext = targetContext;
    updated.compliance = compliance;
  }
  return updated;
}

/**
 * Compute the daily averages and generate the full DailySensorLogRecord
 */
export function computeDailyAveragesFromAccumulator(
  acc: DailySensorAccumulator,
  options: {
    userId?: string;
    userEmail?: string;
    isFirestoreSynced?: boolean;
    syncedAt?: string;
    thresholds?: Partial<Record<SensorChannel, { min: number; max: number }>>;
  } = {}
): DailySensorLogRecord {
  const countFor = (key: SensorChannel) => measurementCount(acc, key);
  const readings = mapReadings(key => {
    const samples = countFor(key);
    const sum = acc.sums[key];
    return samples && finite(sum) ? Number((sum / samples).toFixed(2)) : null;
  });
  const thresh: NonNullable<typeof options.thresholds> = options.thresholds || {
    temperature: { min: 20.0, max: 26.0 },
    ph: { min: 5.6, max: 6.5 },
  };
  const measuredTargets = dailyChannels.filter(key => thresh[key] && readings[key] != null);
  const sampleCount = hasDailySensorReadings(readings) ? acc.sampleCount : 0;
  const isOptimal = measuredTargets.length > 0 && measuredTargets.every(key => {
    const { min, max } = thresh[key]!;
    return readings[key]! >= min && readings[key]! <= max;
  });

  const idPrefix = acc.plantId ? `daily-${acc.plantId}-${acc.dateString}` : `daily-${acc.dateString}`;
  const [year, month, day] = acc.dateString.split('-').map(Number);
  const localDate = new Date(year, (month || 1) - 1, day || 1);

  return {
    ...(acc.targetContext ? { thresholdContext: currentTargetContext(acc.targetContext) } : {}),
    ...(acc.compliance ? { compliancePercent: Math.round(1000 * acc.compliance.optimalSamples / Math.max(1, acc.compliance.samples)) / 10 } : {}),
    ...(acc.periods ? { periodAverages: Object.fromEntries(Object.entries(acc.periods).map(([period, value]) => [period, computeDailyAveragesFromAccumulator(value!, { ...options, thresholds: value!.targetContext?.thresholds || options.thresholds })])) } : {}),
    id: idPrefix,
    dateString: acc.dateString,
    formattedDate: formatReadableDate(localDate),
    timestamp: acc.lastSampleAt,
    plantId: acc.plantId,
    plantName: acc.plantName,
    zone: acc.zone,
    deviceId: acc.deviceId,
    userId: options.userId,
    userEmail: options.userEmail,
    sampleCount,
    isAutomatedDailyAvg: true,
    isFirestoreSynced: Boolean(options.isFirestoreSynced),
    syncedAt: options.syncedAt,
    readings,
    minReadings: mapReadings(key => countFor(key) && finite(acc.mins[key]) ? acc.mins[key] : null),
    maxReadings: mapReadings(key => countFor(key) && finite(acc.maxs[key]) ? acc.maxs[key] : null),
    isOptimal,
    notes: `Automated daily average from ${sampleCount} sensor telemetry readings for ${acc.dateString}.`,
  };
}

/**
 * Merge live daily sensor averages into day-wise plant logs
 * Replaces synthetic readings with actual recorded daily averages for matched days.
 */
export function mergeDailyAveragesIntoPlantDailyLogs(
  dailyLogs: PlantDailyLogRecord[],
  dailyAveragesMap: Record<string, DailySensorLogRecord>
): PlantDailyLogRecord[] {
  if (!dailyAveragesMap || Object.keys(dailyAveragesMap).length === 0) {
    return dailyLogs;
  }

  return dailyLogs.map((log) => {
    const legacy = dailyAveragesMap[log.dateString];
    const avgRecord = dailyAveragesMap[log.plantId + '_' + log.dateString] || (legacy?.plantId === log.plantId ? legacy : undefined);
    if (!avgRecord) return log;

    return {
      ...log,
      readings: currentReadings({ ...log.readings, ...avgRecord.readings }),
      isOptimal: avgRecord.isOptimal,
      isAutomatedDailyAvg: true,
      sampleCount: avgRecord.sampleCount,
      minReadings: currentReadings(avgRecord.minReadings),
      maxReadings: currentReadings(avgRecord.maxReadings),
      isFirestoreSynced: avgRecord.isFirestoreSynced,
      notes: log.notes || avgRecord.notes,
    };
  });
}

/** Remove retired channels when reusing a legacy log from the offline queue. */
export function currentDailySensorRecord(record: DailySensorLogRecord): DailySensorLogRecord {
  const periods: DailySensorLogRecord['periodAverages'] = {};
  if (record.periodAverages?.day) periods.day = currentDailySensorRecord(record.periodAverages.day);
  if (record.periodAverages?.night) periods.night = currentDailySensorRecord(record.periodAverages.night);
  return {
    ...record,
    ...(record.periodAverages ? { periodAverages: periods } : {}),
    ...(record.thresholdContext ? { thresholdContext: currentTargetContext(record.thresholdContext) } : {}),
    readings: currentReadings(record.readings),
    minReadings: currentReadings(record.minReadings ?? record.readings),
    maxReadings: currentReadings(record.maxReadings ?? record.readings),
  };
}

/**
 * Prepare Firestore payload for daily_sensor_logs collection
 */
export function buildDailyLogFirestorePayload(saved: DailySensorLogRecord) {
  const record = currentDailySensorRecord(saved);
  return {
    date: record.dateString,
    dateString: record.dateString,
    ...(record.periodAverages ? { periodAverages: JSON.parse(JSON.stringify(record.periodAverages)) } : {}),
    ...(record.compliancePercent != null ? { compliancePercent: record.compliancePercent } : {}),
    ...(record.thresholdContext ? { thresholdContext: record.thresholdContext } : {}),
    formattedDate: record.formattedDate,
    timestamp: record.timestamp,
    plantId: record.plantId || 'all-zones',
    plantName: record.plantName || 'General Hydroponic Crop',
    zone: record.zone || 'Main Greenhouse Zone',
    deviceId: record.deviceId || 'hygrow-hub',
    userId: record.userId || 'demo-farmer',
    userEmail: record.userEmail || 'farmer@hygrow.local',
    sampleCount: record.sampleCount,
    isAutomatedDailyAvg: true,
    isFirestoreSynced: true,
    readings: record.readings,
    minReadings: record.minReadings,
    maxReadings: record.maxReadings,
    isOptimal: record.isOptimal,
    notes: record.notes || '',
    type: 'daily_sensor_average',
  };
}


/** Choose saved data only for this farmer, plant and assigned device. */
export function getLatestStoredPlantReading(
  records: DailySensorLogRecord[], userId: string, plantId: string, deviceId?: string
): DailySensorLogRecord | null {
  return records.filter((record) => record.userId === userId && record.plantId === plantId &&
    (!record.deviceId || !deviceId || record.deviceId === deviceId) && record.sampleCount > 0 &&
    hasDailySensorReadings(record.readings) &&
    Number.isFinite(Date.parse(record.timestamp)))
    .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))[0] || null;
}

/** A replay must preserve the device attribution and completeness of a saved day. */
export function shouldReplaceDailyReading(candidate: DailySensorLogRecord, saved: Partial<DailySensorLogRecord>) {
  if (saved.deviceId && candidate.deviceId && saved.deviceId !== candidate.deviceId) return false;
  if (!hasDailySensorReadings(candidate.readings)) return false;
  const savedReadings = dailyChannels.filter(key => finite(saved.readings?.[key]));
  if (savedReadings.some(key => !finite(candidate.readings[key]))) return false;
  const previousCount = savedReadings.length ? saved.sampleCount || 1 : 0;
  if (previousCount !== candidate.sampleCount) return candidate.sampleCount > previousCount;
  const savedTimestamp = Date.parse(saved.timestamp || '');
  return !Number.isFinite(savedTimestamp) || Date.parse(candidate.timestamp) > savedTimestamp;
}
