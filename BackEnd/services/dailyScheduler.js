/**
 * HyGrow - Backend Automated Daily Plant Logging & Sensor Integration Service
 * 
 * Scheduled daily runner and manual ingestion engine for multi-set hydroponic telemetry.
 * Automatically aggregates readings per sensor set, maps them to associated plants,
 * guarantees deterministic document IDs (${userId}_${plantId}_${dateString}) to prevent duplicates,
 * records audit logs to 'logging_history', and preserves historical sensor assignments.
 */

import { getDatabase } from './firebase.js';

export const DAILY_SENSOR_KEYS = ['temperature', 'humidity', 'ph', 'tds', 'waterTemp', 'waterLevel', 'lightIntensity', 'vpd'];
export const hasMeasuredDailyReadings = readings => DAILY_SENSOR_KEYS.some(key => Number.isFinite(readings?.[key]));
export const normalizeDailyReadings = readings => Object.fromEntries(
  DAILY_SENSOR_KEYS.map(key => [key, Number.isFinite(readings?.[key]) ? readings[key] : null])
);

export const DEFAULT_BACKEND_SENSOR_SETS = [
  {
    id: 'set-main',
    name: 'Methi',
    zone: 'Zone A (Bench 1-4)',
    zoneId: 'zone-a',
    crop: 'Methi',
    growingSystem: 'NFT (Nutrient Film Technique)',
    deviceId: 'esp32-farm-01',
    associatedPlantIds: ['plant-methi'],
    sensorIds: ['temp-a-01', 'humidity-a-01', 'ph-a-01', 'tds-a-01', 'water-a-01', 'lux-a-01'],
    sensorTypes: ['DHT22 Air Temp/RH', 'Glass pH Electrode', 'TDS Probe', 'Submersible Temp', 'BH1750 Lux'],
    status: 'active',
  },
  {
    id: 'set-dwc',
    name: 'Genovese Basil',
    zone: 'Zone B (Tanks 1-2)',
    zoneId: 'zone-b',
    crop: 'Genovese Basil',
    growingSystem: 'DWC (Deep Water Culture)',
    deviceId: 'esp32-farm-02',
    associatedPlantIds: ['plant-genovese-basil'],
    sensorIds: ['temp-b-02', 'humidity-b-02', 'ph-b-02', 'tds-b-02', 'water-b-02', 'lux-b-02'],
    sensorTypes: ['DHT22 Air Temp/RH', 'Glass pH Electrode', 'TDS Probe', 'Submersible Temp', 'BH1750 Lux'],
    status: 'active',
  },
  {
    id: 'set-nursery',
    name: 'Baby Spinach',
    zone: 'Zone C (Rack Enclosure)',
    zoneId: 'zone-c',
    crop: 'Baby Spinach',
    growingSystem: 'Vertical Aeroponic Column & Plug Trays',
    deviceId: 'esp32-farm-03',
    associatedPlantIds: ['plant-baby-spinach'],
    sensorIds: ['temp-c-03', 'humidity-c-03', 'ph-c-03', 'tds-c-03', 'water-c-03', 'lux-c-03'],
    sensorTypes: ['DHT22 Air Temp/RH', 'Glass pH Electrode', 'TDS Probe', 'Submersible Temp', 'BH1750 Lux'],
    status: 'active',
  },
];

export const PLANT_CROP_METADATA = {
  'plant-methi': { name: 'Methi', variety: 'Fenugreek', stage: 'Vegetative' },
  'plant-butterhead-lettuce': { name: 'Butterhead Lettuce', variety: 'Rex Butterhead', stage: 'Vegetative' },
  'plant-rainbow-chard': { name: 'Rainbow Swiss Chard', variety: 'Bright Lights', stage: 'Leaf Expansion' },
  'plant-cherry-tomatoes': { name: 'Cherry Tomatoes', variety: 'Sweet Million F1', stage: 'Flowering & Fruiting' },
  'plant-crisp-peppers': { name: 'Bell Peppers', variety: 'California Wonder', stage: 'Fruit Swell' },
  'plant-genovese-basil': { name: 'Genovese Basil', variety: 'Italian Sweet Basil', stage: 'Vegetative' },
  'plant-spearmint': { name: 'Fresh Spearmint', variety: 'Moroccan Spearmint', stage: 'Rapid Leafing' },
  'plant-hydro-strawberries': { name: 'Albion Strawberries', variety: 'Day-Neutral Albion', stage: 'Flowering' },
  'plant-baby-spinach': { name: 'Baby Spinach', variety: 'Bloomsdale Long Standing', stage: 'Microgreen/Seedling' },
};

/**
 * Format date in target timezone (YYYY-MM-DD)
 */
export function getDateStringInTimezone(timezone = 'Asia/Kolkata', date = new Date()) {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return formatter.format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

/**
 * Format readable human date: e.g. "Nov 18, 2026"
 */
export function formatHumanDate(dateString) {
  try {
    const [year, month, day] = dateString.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    });
  } catch {
    return dateString;
  }
}

/**
 * Aggregate multiple or single sensor samples into Daily Aggregates
 * Calculates avg, min, max, sample count, first and last timestamps.
 * If sensor is offline or has missing measurements, flags missingMetrics and marks partial.
 */
export function aggregateSensorTelemetry(samples, { fallbackSource = 'hardware' } = {}) {
  const measured = (Array.isArray(samples) ? samples : [])
    .filter(sample => hasMeasuredDailyReadings(sample?.readings ?? sample));
  const sampleList = measured.filter(sample => !sample.isSimulated && (sample.source || fallbackSource) !== 'simulated'
    && !sample.readings?.isSimulated && sample.readings?.source !== 'simulated');
  const isSimulated = measured.length > 0 && sampleList.length === 0;
  const effectiveSource = isSimulated ? 'simulated' : sampleList[0]?.source || fallbackSource;

  const readingStats = Object.fromEntries(DAILY_SENSOR_KEYS.map(key => [key, { sum: 0, count: 0, min: Infinity, max: -Infinity }]));
  const sensorStatuses = {};
  const missingMetrics = [];

  sampleList.forEach((sample) => {
    const reading = sample.readings ?? sample;
    for (const key of DAILY_SENSOR_KEYS) {
      const value = reading[key];
      if (!Number.isFinite(value)) continue;
      const stats = readingStats[key];
      stats.sum += value;
      stats.count += 1;
      stats.min = Math.min(value, stats.min);
      stats.max = Math.max(value, stats.max);
    }
  });

  const readings = {};
  const minReadings = {};
  const maxReadings = {};

  DAILY_SENSOR_KEYS.forEach((key) => {
    const { count, sum, min, max } = readingStats[key];
    if (count) {
      const wholeNumber = ['humidity', 'tds', 'lightIntensity', 'waterLevel'].includes(key);
      const round = wholeNumber ? Math.round : value => Number(value.toFixed(2));
      readings[key] = round(sum / count);
      minReadings[key] = round(min);
      maxReadings[key] = round(max);
      sensorStatuses[key] = 'online';
    } else {
      sensorStatuses[key] = 'offline';
      missingMetrics.push(key);
      readings[key] = null;
      minReadings[key] = null;
      maxReadings[key] = null;
    }
  });

  const firstTimestamp = sampleList[0]?.timestamp || (sampleList.length ? new Date().toISOString() : null);
  const lastTimestamp = sampleList.at(-1)?.timestamp || (sampleList.length ? new Date().toISOString() : null);
  const loggingStatus = isSimulated ? 'simulated' : missingMetrics.length > 0 ? 'partial' : 'complete';

  return {
    readings,
    minReadings,
    maxReadings,
    sampleCount: sampleList.length,
    source: effectiveSource,
    isSimulated,
    loggingStatus,
    sensorStatuses,
    missingMetrics,
    firstReadingAt: firstTimestamp,
    lastReadingAt: lastTimestamp,
  };
}

class DailySchedulerService {
  constructor() {
    this.timezone = 'Asia/Kolkata';
    this.targetHour = 23;
    this.targetMinute = 55;
    this.enabled = true;
    this.lastRunDate = null;
    this.lastExecutionResult = null;
    this.intervalId = null;
    this.isExecuting = false;
  }

  configure({ enabled, timezone, targetHour, targetMinute }) {
    if (enabled !== undefined) this.enabled = Boolean(enabled);
    if (timezone) this.timezone = timezone;
    if (targetHour !== undefined) this.targetHour = Number(targetHour);
    if (targetMinute !== undefined) this.targetMinute = Number(targetMinute);
  }

  getStatus() {
    return {
      enabled: this.enabled,
      timezone: this.timezone,
      targetTime: `${String(this.targetHour).padStart(2, '0')}:${String(this.targetMinute).padStart(2, '0')}`,
      lastRunDate: this.lastRunDate,
      isExecuting: this.isExecuting,
      lastResult: this.lastExecutionResult,
      currentTimeInZone: new Date().toLocaleString('en-US', { timeZone: this.timezone }),
    };
  }

  start() {
    if (this.intervalId) clearInterval(this.intervalId);
    // Check every 60 seconds
    this.intervalId = setInterval(() => {
      this.checkAndTriggerScheduledRun().catch((err) => {
        console.error('[dailyScheduler] Error in scheduled cycle:', err);
      });
    }, 60_000);
  }

  stop() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  async checkAndTriggerScheduledRun() {
    if (!this.enabled || this.isExecuting) return;

    const todayDate = getDateStringInTimezone(this.timezone);
    if (this.lastRunDate === todayDate) return; // Already run for today

    // Check current hour and minute in timezone
    const nowParts = new Intl.DateTimeFormat('en-US', {
      timeZone: this.timezone,
      hour: 'numeric',
      minute: 'numeric',
      hour12: false,
    }).formatToParts(new Date());

    const currentHour = Number(nowParts.find((p) => p.type === 'hour')?.value || 0);
    const currentMinute = Number(nowParts.find((p) => p.type === 'minute')?.value || 0);

    if (currentHour >= this.targetHour && currentMinute >= this.targetMinute) {
      console.log(`[dailyScheduler] Triggering scheduled logging for date ${todayDate} (${this.timezone})...`);
      await this.executeDailyPlantLogging({
        date: todayDate,
        timezone: this.timezone,
        source: 'automated-scheduler',
        triggeredBy: 'system-cron',
      });
    }
  }

  /**
   * Main execution engine:
   * Aggregates readings for each sensor set and updates/creates plant_daily_logs for associated plants.
   */
  async executeDailyPlantLogging({
    date,
    timezone = this.timezone,
    source = 'automated-scheduler',
    triggeredBy = 'system',
    userId = 'demo-farmer',
    userEmail = 'farmer@hygrow.local',
    rawReadingsBySet = {},
    db: customDb,
  } = {}) {
    if (this.isExecuting) {
      return { success: false, message: 'Logging already in progress' };
    }

    this.isExecuting = true;
    const executionId = `exec-${Date.now()}`;
    const dateString = date || getDateStringInTimezone(timezone);
    const formattedDate = formatHumanDate(dateString);
    const startTime = Date.now();

    try {
      const db = customDb || (await getDatabase());
      const sensorSets = DEFAULT_BACKEND_SENSOR_SETS.filter((set) =>
        Array.isArray(rawReadingsBySet[set.id]) && rawReadingsBySet[set.id].length > 0
      );
      const loggedRecords = [];

      // Process each sensor set independently
      for (const set of sensorSets) {
        // Skip sets that have no readings for this run.
        const aggregation = aggregateSensorTelemetry(rawReadingsBySet[set.id]);
        if (!aggregation.sampleCount) continue;

        // Associated plants for this sensor set
        const plantIds = set.associatedPlantIds || [];

        for (const plantId of plantIds) {
          const plantMeta = PLANT_CROP_METADATA[plantId] || {
            name: set.crop || 'Hydroponic Crop',
            variety: 'Standard Variety',
            stage: 'Cultivation',
          };

          // Deterministic Document ID: ${userId}_${plantId}_${dateString}
          const docId = `${userId}_${plantId}_${dateString}`;
          const plantLogDocRef = db.collection('plant_daily_logs').doc(docId);

          const snapshot = await plantLogDocRef.get();
          const existingData = snapshot.exists ? snapshot.data() : null;
          if (existingData?.userId === userId && !existingData.isSimulated && hasMeasuredDailyReadings(existingData.readings)
            && existingData.sampleCount >= aggregation.sampleCount) continue;

          const recordPayload = {
            id: docId,
            plantId,
            cropName: plantMeta.name,
            variety: plantMeta.variety,
            stage: plantMeta.stage,
            dateString,
            formattedDate,
            timestamp: new Date().toISOString(),
            // Historical Sensor Immutability: preserve the sensor set assigned at the time of log
            sensorSetId: existingData?.sensorSetId || set.id,
            zone: existingData?.zone || set.zone,
            zoneId: existingData?.zoneId || set.zoneId,
            growingSystem: existingData?.growingSystem || set.growingSystem,
            deviceId: existingData?.deviceId || set.deviceId,
            source: aggregation.source,
            isSimulated: aggregation.isSimulated,
            loggingStatus: aggregation.loggingStatus,
            sampleCount: aggregation.sampleCount,
            sensorStatuses: aggregation.sensorStatuses,
            missingMetrics: aggregation.missingMetrics,
            readings: aggregation.readings,
            minReadings: aggregation.minReadings,
            maxReadings: aggregation.maxReadings,
            firstReadingAt: aggregation.firstReadingAt,
            lastReadingAt: aggregation.lastReadingAt,
            isAutomatedDailyAvg: true,
            isFirestoreSynced: true,
            userId,
            userEmail,
            notes: `Recorded via ${source} for ${plantMeta.name} from sensor set ${set.name} (${aggregation.sampleCount} samples).`,
            createdAt: existingData?.createdAt || new Date(),
            updatedAt: new Date(),
            lastFetchedAt: new Date().toISOString(),
          };

          await plantLogDocRef.set(recordPayload, { merge: true });

          loggedRecords.push(recordPayload);
        }
      }

      // Record audit entry in logging_history
      const auditPayload = {
        executionId,
        date: dateString,
        formattedDate,
        timezone,
        source,
        triggeredBy,
        sensorSetsProcessed: sensorSets.length,
        recordsLogged: loggedRecords.length,
        durationMs: Date.now() - startTime,
        status: 'success',
        createdAt: new Date(),
      };

      try {
        await db.collection('logging_history').doc(executionId).set(auditPayload);
      } catch (_e) {
        // Mock fallback
      }

      this.lastRunDate = dateString;
      this.lastExecutionResult = {
        success: true,
        executionId,
        date: dateString,
        recordsLogged: loggedRecords.length,
        timestamp: new Date().toISOString(),
      };

      return {
        success: true,
        executionId,
        date: dateString,
        timezone,
        sensorSetsProcessed: sensorSets.length,
        recordsLogged: loggedRecords.length,
        records: loggedRecords,
      };
    } catch (err) {
      console.error('[dailyScheduler] executeDailyPlantLogging error:', err);
      this.lastExecutionResult = {
        success: false,
        executionId,
        date: dateString,
        error: err.message,
        timestamp: new Date().toISOString(),
      };
      throw err;
    } finally {
      this.isExecuting = false;
    }
  }

  /**
   * Manual Single-Plant Fetch:
   * Fetches latest readings from that plant's assigned sensor set and creates/updates plant_daily_logs record.
   */
  async fetchAndLogSinglePlant({
    plantId,
    preferredSetId,
    date,
    timezone = this.timezone,
    rawReading,
    source = 'manual-plant-fetch',
    userId = 'demo-farmer',
    userEmail = 'farmer@hygrow.local',
    db: customDb,
  }) {
    if (!plantId) throw new Error('plantId is required.');

    const dateString = date || getDateStringInTimezone(timezone);
    const formattedDate = formatHumanDate(dateString);
    const db = customDb || (await getDatabase());

    // Identify assigned sensor set
    let targetSet = DEFAULT_BACKEND_SENSOR_SETS.find((s) => s.id === preferredSetId);
    if (!targetSet) {
      targetSet = DEFAULT_BACKEND_SENSOR_SETS.find((s) => s.associatedPlantIds?.includes(plantId)) || DEFAULT_BACKEND_SENSOR_SETS[0];
    }

    const aggregation = aggregateSensorTelemetry(rawReading ? [rawReading] : []);

    const plantMeta = PLANT_CROP_METADATA[plantId] || {
      name: targetSet.crop || 'Hydroponic Plant',
      variety: 'Cultivar',
      stage: 'Vegetative',
    };

    const docId = `${userId}_${plantId}_${dateString}`;
    const docRef = db.collection('plant_daily_logs').doc(docId);

    if (!aggregation.sampleCount) {
      return { success: false, message: 'A measured sensor reading is required.' };
    }
    const snapshot = await docRef.get();
    const existingData = snapshot.exists ? snapshot.data() : null;
    if (existingData?.userId === userId && !existingData.isSimulated && hasMeasuredDailyReadings(existingData.readings)
      && existingData.sampleCount >= aggregation.sampleCount) {
      return { success: true, id: docId, sensorSetId: existingData.sensorSetId, record: existingData };
    }

    const payload = {
      id: docId,
      plantId,
      cropName: plantMeta.name,
      variety: plantMeta.variety,
      stage: plantMeta.stage,
      dateString,
      formattedDate,
      timestamp: new Date().toISOString(),
      // Historical Immutability
      sensorSetId: existingData?.sensorSetId || targetSet.id,
      zone: existingData?.zone || targetSet.zone,
      zoneId: existingData?.zoneId || targetSet.zoneId,
      growingSystem: existingData?.growingSystem || targetSet.growingSystem,
      deviceId: existingData?.deviceId || targetSet.deviceId,
      source: aggregation.source,
      isSimulated: aggregation.isSimulated,
      loggingStatus: aggregation.loggingStatus,
      sampleCount: aggregation.sampleCount,
      sensorStatuses: aggregation.sensorStatuses,
      missingMetrics: aggregation.missingMetrics,
      readings: aggregation.readings,
      minReadings: aggregation.minReadings,
      maxReadings: aggregation.maxReadings,
      firstReadingAt: aggregation.firstReadingAt,
      lastReadingAt: aggregation.lastReadingAt,
      isAutomatedDailyAvg: true,
      isFirestoreSynced: true,
      userId,
      userEmail,
      notes: `Manual fetch completed from sensor set ${targetSet.name} (${aggregation.sampleCount} sample).`,
      createdAt: existingData?.createdAt || new Date(),
      updatedAt: new Date(),
      lastFetchedAt: new Date().toISOString(),
    };

    await docRef.set(payload, { merge: true });

    return {
      success: true,
      id: docId,
      sensorSetId: targetSet.id,
      record: payload,
    };
  }
}

export const dailyScheduler = new DailySchedulerService();
