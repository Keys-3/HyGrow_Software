import { Router } from 'express';
import { getDatabase } from '../services/firebase.js';
import { HttpError } from '../utils/errors.js';
import { identifier } from '../utils/validation.js';
import {
  dailyScheduler, DAILY_SENSOR_KEYS, DEFAULT_BACKEND_SENSOR_SETS, hasMeasuredDailyReadings, normalizeDailyReadings,
} from '../services/dailyScheduler.js';

const validReadings = readings => readings?.isSimulated !== true && readings?.source !== 'simulated'
  && hasMeasuredDailyReadings(readings);

function availableKeys(sensorFields) {
  return Object.fromEntries(DAILY_SENSOR_KEYS.filter(key => Object.hasOwn(sensorFields, key))
    .map(key => [key, sensorFields[key]]));
}

function logResponse(record) {
  const result = { ...record };
  delete result.zone;
  delete result.zoneId;
  for (const field of ['readings', 'minReadings', 'maxReadings', 'sensorStatuses']) {
    if (record[field]) result[field] = availableKeys(record[field]);
  }
  if (Array.isArray(record.missingMetrics)) result.missingMetrics = record.missingMetrics.filter(key => DAILY_SENSOR_KEYS.includes(key));
  if (record.thresholdContext) {
    result.thresholdContext = { ...record.thresholdContext };
    for (const field of ['thresholds', 'day', 'night']) {
      if (record.thresholdContext[field]) result.thresholdContext[field] = availableKeys(record.thresholdContext[field]);
    }
  }
  if (record.periodAverages) result.periodAverages = Object.fromEntries(Object.entries(record.periodAverages)
    .filter(([, period]) => period).map(([key, period]) => [key, logResponse(period)]));
  return result;
}

export function createDailyLogsRouter({ database = getDatabase } = {}) {
  const router = Router();
  router.use((req, _res, next) => {
    if (!req.user?.uid) return next(new HttpError(401, 'Please sign in.'));
    next();
  });

  /**
   * GET /api/daily-sensor-logs/status
   * Get scheduler status and recent execution summary
   */
  router.get('/status', (req, res) => {
    res.json({
      success: true,
      scheduler: dailyScheduler.getStatus(),
      sensorSets: DEFAULT_BACKEND_SENSOR_SETS.map((s) => ({
        id: s.id,
        name: s.name,
        crop: s.crop,
        growingSystem: s.growingSystem,
        status: s.status,
        associatedPlantIds: s.associatedPlantIds,
        sensorIds: s.sensorIds,
      })),
    });
  });

  /**
   * POST /api/daily-sensor-logs/trigger
   * Bulk manual trigger: "Fetch All Sensor Sets & Update Plant Logs"
   */
  router.post('/trigger', async (req, res) => {
    try {
      const userId = req.user.uid;
      const userEmail = req.user.email || '';
      const rawReadingsBySet = req.body.rawReadingsBySet || {};
      const timezone = req.body.timezone || 'Asia/Kolkata';

      const result = await dailyScheduler.executeDailyPlantLogging({
        timezone,
        source: 'manual-bulk-fetch',
        triggeredBy: userId,
        userId,
        userEmail,
        rawReadingsBySet,
        db: await database(),
      });

      res.json({ ...result, records: result.records?.map(logResponse) });
    } catch (err) {
      console.error('[dailyLogs] Error executing manual trigger:', err);
      res.status(500).json({
        success: false,
        error: err.message || 'Failed to trigger plant sensor logging.',
      });
    }
  });

  /**
   * POST /api/daily-sensor-logs/fetch-plant
   * Single-plant manual fetch: "Fetch Sensor Data & Create Today's Log"
   */
  router.post('/fetch-plant', async (req, res, next) => {
    try {
      const { sensorSetId, rawReading, timezone } = req.body;
      const plantId = identifier(req.body.plantId, 'plant ID');
      if (!validReadings(rawReading)) throw new HttpError(400, 'A measured sensor reading is required.');

      const userId = req.user.uid;
      const userEmail = req.user.email || '';

      const result = await dailyScheduler.fetchAndLogSinglePlant({
        plantId,
        preferredSetId: sensorSetId,
        rawReading,
        timezone: timezone || 'Asia/Kolkata',
        source: 'manual-plant-fetch',
        userId,
        userEmail,
        db: await database(),
      });

      res.json({ ...result, record: result.record ? logResponse(result.record) : undefined });
    } catch (err) {
      next(err);
    }
  });

  /**
   * GET /api/daily-sensor-logs/plant-logs
   * Fetch records from `plant_daily_logs` collection
   */
  router.get('/plant-logs', async (req, res) => {
    try {
      const db = await database();
      const plantId = req.query.plantId;
      const date = req.query.date;
      const limit = Math.max(1, Math.min(Math.trunc(Number(req.query.limit)) || 365, 365));

      let queryRef = db.collection('plant_daily_logs').where('userId', '==', req.user.uid);

      if (plantId) {
        queryRef = queryRef.where('plantId', '==', plantId);
      }
      if (date) {
        queryRef = queryRef.where('dateString', '==', date);
      }

      const snapshot = await queryRef.limit(limit).get();
      const logs = [];

      snapshot.forEach((doc) => {
        logs.push({
          id: doc.id,
          ...logResponse(doc.data()),
        });
      });

      logs.sort((a, b) => {
        const dateA = a.dateString || a.timestamp || '';
        const dateB = b.dateString || b.timestamp || '';
        return dateB.localeCompare(dateA);
      });

      res.json({
        success: true,
        count: logs.length,
        logs,
      });
    } catch (err) {
      console.error('[dailyLogs] Error fetching plant_daily_logs:', err);
      res.status(500).json({
        success: false,
        error: err.message || 'Failed to fetch plant daily logs.',
      });
    }
  });

  /**
   * GET /api/daily-sensor-logs/history
   * Audit trail records from `logging_history`
   */
  router.get('/history', async (req, res) => {
    try {
      const db = await database();
      const limit = Math.max(1, Math.min(Math.trunc(Number(req.query.limit)) || 50, 100));

      const snapshot = await db.collection('logging_history').where('triggeredBy', '==', req.user.uid).limit(limit).get();
      const history = [];

      snapshot.forEach((doc) => {
        history.push({
          id: doc.id,
          ...doc.data(),
        });
      });

      history.sort((a, b) => {
        const timeA = a.timestamp || a.date || '';
        const timeB = b.timestamp || b.date || '';
        return timeB.localeCompare(timeA);
      });

      res.json({
        success: true,
        count: history.length,
        history,
      });
    } catch (err) {
      console.error('[dailyLogs] Error fetching logging history:', err);
      res.status(500).json({
        success: false,
        error: err.message || 'Failed to fetch logging history.',
      });
    }
  });

  /**
   * DELETE /api/daily-sensor-logs/log/:id
   * Delete a specific daily log document by ID (e.g. plant-butterhead-lettuce_2026-11-18)
   */
  router.delete('/log/:id', async (req, res, next) => {
    try {
      const id = identifier(req.params.id, 'log ID');
      const db = await database();
      const ref = db.collection('plant_daily_logs').doc(id);
      await db.runTransaction(async transaction => {
        const log = await transaction.get(ref);
        if (!log.exists || log.data()?.userId !== req.user.uid) throw new HttpError(404, 'Log not found.');
        transaction.delete(ref);
      });

      res.json({
        success: true,
        message: `Log record '${id}' deleted successfully.`,
        deletedId: id,
      });
    } catch (err) {
      next(err);
    }
  });

  /**
   * DELETE /api/daily-sensor-logs/plant/:plantId
   * Delete entire historical record for a specific plant
   */
  router.delete('/plant/:plantId', async (req, res, next) => {
    try {
      const plantId = identifier(req.params.plantId, 'plant ID');
      const db = await database();
      let count = 0;
      for (const collection of ['plant_daily_logs', 'plant_logs']) {
        const query = db.collection(collection).where('userId', '==', req.user.uid).where('plantId', '==', plantId).limit(400);
        while (true) {
          const snapshot = await query.get();
          if (!snapshot.docs.length) break;
          const batch = db.batch();
          for (const item of snapshot.docs) batch.delete(item.ref);
          await batch.commit();
          count += snapshot.docs.length;
          if (snapshot.docs.length < 400) break;
        }
      }

      res.json({
        success: true,
        message: `Deleted ${count} historical log documents for plant '${plantId}'.`,
        plantId,
        deletedCount: count,
      });
    } catch (err) {
      next(err);
    }
  });

  /**
   * GET /api/daily-sensor-logs
   * Fetch daily sensor average logs from Firestore
   */
  router.get('/', async (req, res) => {
    try {
      const db = await database();
      const limit = Math.max(1, Math.min(Math.trunc(Number(req.query.limit)) || 365, 365));
      const plantId = req.query.plantId;

      let queryRef = db.collection('daily_sensor_logs').where('userId', '==', req.user.uid);
      if (plantId) {
        queryRef = queryRef.where('plantId', '==', plantId);
      }

      const snapshot = await queryRef.limit(limit).get();
      const logs = [];

      snapshot.forEach((doc) => {
        logs.push({
          id: doc.id,
          ...logResponse(doc.data()),
        });
      });

      logs.sort((a, b) => {
        const dateA = a.date || a.timestamp || '';
        const dateB = b.date || b.timestamp || '';
        return dateB.localeCompare(dateA);
      });

      res.json({
        success: true,
        count: logs.length,
        logs,
      });
    } catch (err) {
      console.error('[dailyLogs] Error fetching daily sensor logs:', err);
      res.status(500).json({
        success: false,
        error: err.message || 'Failed to fetch daily sensor logs.',
      });
    }
  });

  /**
   * POST /api/daily-sensor-logs
   * Store or update a daily average sensor record in Firestore
   */
  router.post('/', async (req, res, next) => {
    try {
      const {
        date,
        plantId,
        plantName,
        deviceId,
        sampleCount,
        readings,
        minReadings,
        maxReadings,
        isOptimal,
        notes,
      } = req.body;

      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^[A-Za-z0-9_-]{1,128}$/.test(plantId) || !validReadings(readings)) {
        return res.status(400).json({
          success: false,
          error: 'Fields "date" (YYYY-MM-DD), "plantId" and "readings" are required.',
        });
      }

      const db = await database();
      const userId = req.user.uid;
      const userEmail = req.user.email || '';
      const docId = `${userId}_${plantId}_${date}`;
      const defaultDeviceId = 'hygrow-sensor-hub';
      const dailyRef = db.collection('daily_sensor_logs').doc(docId);
      const summaryRef = db.collection('plant_logs').doc(`daily-avg-${docId}`);

      const docPayload = {
        date,
        plantId,
        timestamp: new Date().toISOString(),
        plantName: plantName || 'Hydroponic Crop',
        deviceId: deviceId || defaultDeviceId,
        userId,
        userEmail,
        sampleCount: Number(sampleCount) || 1,
        isAutomatedDailyAvg: true,
        isFirestoreSynced: true,
        readings: normalizeDailyReadings(readings),
        minReadings: normalizeDailyReadings(minReadings || readings),
        maxReadings: normalizeDailyReadings(maxReadings || readings),
        isOptimal: isOptimal !== undefined ? Boolean(isOptimal) : true,
        notes: notes || `Automated daily average recorded for ${date}.`,
        updatedAt: new Date(),
      };

      const record = await db.runTransaction(async transaction => {
        const [daily, summary] = await Promise.all([transaction.get(dailyRef), transaction.get(summaryRef)]);
        const existingDaily = daily.data();
        const existingSummary = summary.data();
        if ([existingDaily, existingSummary].some(existing => existing && existing.userId !== userId)) {
          throw new HttpError(409, 'This daily log could not be saved.');
        }
        const recordedDeviceId = [existingDaily?.deviceId, existingSummary?.deviceId]
          .find(id => id && id !== defaultDeviceId);
        const saved = { ...docPayload, deviceId: recordedDeviceId || docPayload.deviceId };
        transaction.set(dailyRef, saved, { merge: true });

        transaction.set(summaryRef, {
          plantId,
          userId,
          userEmail,
          plantName: saved.plantName,
          deviceId: saved.deviceId,
          stage: 'Daily Telemetry Summary',
          notes: saved.notes,
          readings: saved.readings,
          timestamp: saved.timestamp,
          isDailyAverageSummary: true,
          sampleCount: saved.sampleCount,
          updatedAt: saved.updatedAt,
        }, { merge: true });
        return saved;
      });

      res.json({
        success: true,
        id: docId,
        record,
      });
    } catch (err) {
      if (err instanceof HttpError) return next(err);
      console.error('[dailyLogs] Error storing daily sensor log:', err);
      res.status(500).json({
        success: false,
        error: err.message || 'Failed to store daily sensor log.',
      });
    }
  });

  return router;
}

export default createDailyLogsRouter();
