import { usePlantTargets } from './usePlantTargets';
import { getPlantTargets, targetStatus, getFarmDateString } from '../utils/plantThresholds';
/**
 * HyGrow - Automated Daily Sensor Logger Hook
 * Automatically captures continuous sensor telemetry throughout the day,
 * computes running daily averages for measured channels,
 * and stores/syncs the daily average record to Firestore for future agronomic analysis.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';
import {
  collection,
  doc,
  documentId,
  getDocs,
  getDocsFromServer,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  runTransaction,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { auth, db } from '../../firebase';
import useAppStore from '../store/useAppStore';
import useSensorData from './useSensorData';
import { hasMeasuredTelemetry, realMeasuredTelemetry } from '../utils/realTelemetry';
import { createDailyLogDocuments } from '../services/createDailyLogDocuments';
import {
  DailySensorAccumulator,
  DailySensorLogRecord,
  addReadingToDailyAccumulator,
  buildDailyLogFirestorePayload,
  computeDailyAveragesFromAccumulator,
  createEmptyDailyAccumulator,
  currentDailySensorRecord,
  hasDailySensorReadings,
  shouldReplaceDailyReading,
  getLatestStoredPlantReading,
} from '../utils/dailySensorAveraging';

const ACCUM_CACHE_PREFIX = 'hygrow_daily_sensor_accum:v2:';
const RECORDS_CACHE_PREFIX = 'hygrow_daily_sensor_records:';
const ACK_CACHE_PREFIX = 'hygrow_daily_sensor_ack:';
const MANUAL_CACHE_PREFIX = 'hygrow_daily_sensor_pending:';

const activeWrites = new Set<string>();

// Minimum interval in milliseconds between adding raw sensor samples to daily accumulator
const SAMPLE_INTERVAL_MS = 20_000; // 20 seconds between sample recordings

// Automated periodic cloud sync interval
const CLOUD_SYNC_INTERVAL_MS = 120_000; // 2 minutes

const recordKey = (plantId: string, date: string) => `${plantId}_${date}`;

function readSavedDailyRecord(entry: QueryDocumentSnapshot): DailySensorLogRecord | null {
  const data = entry.data();
  const dateString = data.dateString || data.date || entry.id.replace(/^daily-/, '');
  const timestamp = typeof data.timestamp === 'string' ? data.timestamp : data.timestamp?.toDate?.()?.toISOString();
  if (!data.plantId || !timestamp || !hasDailySensorReadings(data.readings) || data.isSimulated || data.source === 'simulated') return null;
  return currentDailySensorRecord({
    ...data, id: entry.id, dateString, timestamp, formattedDate: data.formattedDate || dateString,
    sampleCount: data.sampleCount || 1, isAutomatedDailyAvg: true, isFirestoreSynced: true,
    minReadings: data.minReadings || data.readings, maxReadings: data.maxReadings || data.readings,
    isOptimal: Boolean(data.isOptimal),
  } as DailySensorLogRecord);
}


export function useDailySensorLogger(options: {
  plantId?: string;
  plantName?: string;
  plantCategory?: string;
  thresholdPolicy?: import('../utils/plantThresholds').ThresholdPolicy;
  zone?: string;
  sensorSetId?: string;
  enabled?: boolean;
  backgroundSync?: boolean;
} = {}) {
  const user = useAppStore((state) => state.user);
  const sensorSet = useAppStore((state) => state.sensorSets.find((set) => set.id === options.sensorSetId));
  const targetPlant = useMemo(() => ({ ...sensorSet, crop: options.plantName || sensorSet?.crop, plantCategory: options.plantCategory || sensorSet?.plantCategory, thresholdPolicy: options.thresholdPolicy || sensorSet?.thresholdPolicy }), [sensorSet, options.plantName, options.plantCategory, options.thresholdPolicy]);
  const targetContext = usePlantTargets(targetPlant);
  const thresholds = targetContext.thresholds;
  const userId = user?.id || 'demo-farmer';
  const userEmail = user?.email || 'farmer@hygrow.local';

  const { current: sensorReading, stale, deviceId, cloudAvailable, localAvailable, error } = useSensorData(options.sensorSetId);
  const telemetry = useMemo(() => sensorReading && hasMeasuredTelemetry(sensorReading) ? realMeasuredTelemetry(sensorReading) : null, [sensorReading]);
  const isOffline = stale || !telemetry || telemetry.deviceId !== deviceId;

  const [todayDateString, setTodayDateString] = useState<string>(() => getFarmDateString(new Date(), targetContext.timeZone));
  const [accumulator, setAccumulator] = useState<DailySensorAccumulator>(() =>
    createEmptyDailyAccumulator(getFarmDateString(new Date(), targetContext.timeZone), {
      plantId: options.plantId,
      plantName: options.plantName,
      zone: options.zone,
      deviceId,
    })
  );

  const [recordCache, setRecordCache] = useState<{ key: string; records: Record<string, DailySensorLogRecord> }>({ key: '', records: {} });
  const [pendingCache, setPendingCache] = useState<{ key: string; records: Record<string, DailySensorLogRecord> }>({ key: '', records: {} });
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  const [loadedAccumulatorKey, setLoadedAccumulatorKey] = useState<string | null>(null);
  const lastSampleIdentity = useRef<string | null>(null);
  const lastSampleTimeRef = useRef<number>(0);
  const lastSyncTimeRef = useRef<number>(0);


  const accumCacheKey = `${ACCUM_CACHE_PREFIX}${userId}:${options.plantId}:${deviceId}:${todayDateString}`;
  const recordsCacheKey = `${RECORDS_CACHE_PREFIX}${userId}`;
  const dailyRecordsMap = recordCache.key === recordsCacheKey ? recordCache.records : {};
  const currentSession = auth.currentUser;
  const isCurrent = useCallback(() => Boolean(user && auth.currentUser === currentSession && currentSession?.uid === userId &&
    useAppStore.getState().user?.id === userId), [userId, Boolean(user), currentSession]);

  // Load the accumulator for the active plant, device, and farm date.
  useEffect(() => {
    let active = true;
    setAccumulator(createEmptyDailyAccumulator(todayDateString, {
      plantId: options.plantId,
      plantName: options.plantName,
      zone: options.zone,
      deviceId,
    }));
    lastSampleTimeRef.current = 0;
    lastSampleIdentity.current = null;
    lastSyncTimeRef.current = 0;
    setLastSyncedAt(null);
    (async () => {
      try {
        const cachedAccum = await AsyncStorage.getItem(accumCacheKey);
        if (cachedAccum && active) {
          const parsed = JSON.parse(cachedAccum);
          if (parsed?.dateString === todayDateString && parsed.plantId === options.plantId) {
            setAccumulator(parsed);
          }
        }

      } catch (err) {
        console.warn('[useDailySensorLogger] Error reading cache:', err);
      } finally {
        if (active) setLoadedAccumulatorKey(accumCacheKey);
      }
    })();
    return () => {
      active = false;
    };
  }, [accumCacheKey, recordsCacheKey, todayDateString, options.plantId, options.plantName, options.zone, deviceId]);

  useEffect(() => {
    if (!user?.id || user.role === 'customer') return;
    let active = true;
    let unsubscribe = () => {};
    const applyRecords = (records: Record<string, DailySensorLogRecord>) => {
      if (active && isCurrent()) setRecordCache({ key: recordsCacheKey, records });
    };
    void (async () => {
      try {
        const cached = await AsyncStorage.getItem(recordsCacheKey);
        const parsed = cached ? JSON.parse(cached) as Record<string, DailySensorLogRecord> : {};
        applyRecords(Object.fromEntries(Object.entries(parsed)
          .filter(([, record]) => record?.userId === userId && hasDailySensorReadings(record.readings))
          .map(([id, record]) => [id, currentDailySensorRecord(record)])));
      } catch {
        applyRecords({});
      }
      if (!active || !isCurrent()) return;
      const q = query(collection(db, 'daily_sensor_logs'), where('userId', '==', userId));
      unsubscribe = onSnapshot(q, { includeMetadataChanges: true }, snapshot => {
        if (!active || !isCurrent() || snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
        const records: Record<string, DailySensorLogRecord> = {};
        snapshot.forEach(entry => {
          const record = readSavedDailyRecord(entry);
          if (!record?.plantId || record.userId !== userId) return;
          const key = recordKey(record.plantId, record.dateString);
          if (!records[key] || record.id === userId + '_' + key) records[key] = record;
        });
        applyRecords(records);
        void AsyncStorage.setItem(recordsCacheKey, JSON.stringify(records)).catch(() => {});
      }, error => console.warn('Could not refresh saved daily logs:', error));
    })();
    return () => { active = false; unsubscribe(); };
  }, [user?.role, userId, recordsCacheKey, isCurrent]);

  // 3. Today's computed DailySensorLogRecord derived from running accumulator
  const todayRecord: DailySensorLogRecord = useMemo(() => {
    return computeDailyAveragesFromAccumulator(accumulator, {
      userId,
      userEmail,
      thresholds,
      isFirestoreSynced: Boolean(lastSyncedAt),
      syncedAt: lastSyncedAt || undefined,
    });
  }, [accumulator, userId, userEmail, lastSyncedAt, thresholds]);

  const syncRecordToFirestore = useCallback(async (saved: DailySensorLogRecord) => {
    const record = currentDailySensorRecord(saved);
    if (!record.plantId || !record.sampleCount || !hasDailySensorReadings(record.readings)) throw new Error('Waiting for a fresh sensor reading.');
    if (!isCurrent()) throw new Error('The sign-in session changed.');
    const plantId = record.plantId;
    const recordId = recordKey(plantId, record.dateString);
    const tombstoneKey = 'hygrow_deleted_log_days:' + userId;
    const isDeleted = async () => {
      const deleted = JSON.parse(await AsyncStorage.getItem(tombstoneKey) || '{}');
      return deleted[plantId + '_all'] || deleted[recordId];
    };
    if (await isDeleted()) return;

    const docId = userId + '_' + recordId;
    if (activeWrites.has(docId)) throw new Error('A sensor log is already syncing.');
    activeWrites.add(docId);
    setIsSyncing(true);
    setSyncError(null);
    try {
      const context = record.thresholdContext || getPlantTargets(targetPlant, new Date(record.timestamp));
      const adjusted = {
        ...record,
        thresholdContext: context,
        isOptimal: record.thresholdContext || record.periodAverages ? record.isOptimal :
          Object.entries(record.readings).filter(([, value]) => typeof value === 'number').every(([key, value]) => targetStatus(value, context.thresholds[key]) === 'normal'),
      };
      const payload = buildDailyLogFirestorePayload(adjusted);
      const dailyRef = doc(db, 'daily_sensor_logs', docId);
      const plantRef = doc(db, 'plant_daily_logs', docId);
      const summaryRef = doc(db, 'plant_logs', 'daily-avg-' + docId);
      const summary = {
        userId, userEmail, plantName: record.plantName || 'Hydroponic Daily Average',
        stage: 'Daily Telemetry Summary', notes: record.notes || '',
        plantId, readings: payload.readings, thresholdContext: payload.thresholdContext,
        timestamp: record.timestamp, isDailyAverageSummary: true, sampleCount: record.sampleCount,
      };
      const canReplace = (data: Partial<DailySensorLogRecord> | undefined) => !data || shouldReplaceDailyReading(adjusted, {
        ...data, timestamp: typeof data.timestamp === 'string' ? data.timestamp : undefined,
      });
      const isSameReading = (data: Partial<DailySensorLogRecord> | undefined) => data?.deviceId === adjusted.deviceId &&
        data?.timestamp === adjusted.timestamp && data?.sampleCount === adjusted.sampleCount;
      const syncExisting = () => runTransaction(db, async transaction => {
        if (!isCurrent()) throw new Error('The sign-in session changed.');
        const [daily, plant] = await Promise.all([transaction.get(dailyRef), transaction.get(plantRef)]);
        if (!isCurrent()) throw new Error('The sign-in session changed.');
        if (await isDeleted()) return;
        if (!isCurrent()) throw new Error('The sign-in session changed.');

        const ownsOrMissing = [daily, plant].every(entry => !entry.exists() || entry.data()?.userId === userId);
        if (!ownsOrMissing) throw new Error('You do not have permission to write this sensor log.');
        const candidates = [daily, plant].filter(entry => canReplace(entry.data()));
        if (!candidates.length || ![daily, plant].every(entry => canReplace(entry.data()) || isSameReading(entry.data()))) return;

        const timestamp = serverTimestamp();
        for (const entry of candidates) transaction.set(entry.ref, { ...payload, updatedAt: timestamp }, { merge: true });
        transaction.set(summaryRef, { ...summary, createdAt: timestamp }, { merge: true });
      });
      try {
        await syncExisting();
      } catch (error) {
        if ((error as {code?: string})?.code !== 'permission-denied') throw error;
        // Existing rules deny direct reads of absent documents. An owner-scoped query
        // is permitted, then a create-only batch cannot overwrite another client's data.
        const lookUp = (name: string, id: string) => getDocsFromServer(query(collection(db, name),
          where('userId', '==', userId), where(documentId(), '==', id)));
        const [daily, plant, rollup] = await Promise.all([
          lookUp('daily_sensor_logs', docId), lookUp('plant_daily_logs', docId), lookUp('plant_logs', 'daily-avg-' + docId),
        ]);
        if (!daily.empty && !plant.empty) throw error;
        if (![...daily.docs, ...plant.docs].every(entry => canReplace(entry.data()) || isSameReading(entry.data()))) return;
        const token = await currentSession?.getIdToken();
        if (await isDeleted()) return;
        if (!isCurrent() || !token || !db.app.options.projectId) throw new Error('The sign-in session changed.');
        await createDailyLogDocuments(db.app.options.projectId, token, [
          ...(daily.empty ? [{ path: dailyRef.path, data: payload, serverTimestampField: 'updatedAt' }] : []),
          ...(plant.empty ? [{ path: plantRef.path, data: payload, serverTimestampField: 'updatedAt' }] : []),
          ...(rollup.empty ? [{ path: summaryRef.path, data: summary, serverTimestampField: 'createdAt' }] : []),
        ]);
        if (!daily.empty || !plant.empty || !rollup.empty) await syncExisting();
      }
      if (isCurrent()) setLastSyncedAt(new Date().toISOString());
    } catch (error) {
      if (isCurrent()) setSyncError(error instanceof Error ? error.message : 'Daily logs could not sync.');
      throw error;
    } finally {
      activeWrites.delete(docId);
      if (isCurrent()) setIsSyncing(false);
    }
  }, [userId, userEmail, targetPlant, isCurrent, currentSession]);

  // 5. Ingest incoming telemetry readings into accumulator automatically
  useEffect(() => {
    if (options.enabled === false || !isCurrent()) return;
    if (!telemetry || isOffline || loadedAccumulatorKey !== accumCacheKey ||
      !options.plantId || accumulator.plantId !== options.plantId) return;

    if (getFarmDateString(new Date(), targetContext.timeZone) !== todayDateString) return;
    if (telemetry.lastSensorTimestamp && getFarmDateString(new Date(telemetry.lastSensorTimestamp), targetContext.timeZone) !== todayDateString) return;

    const identity = `${telemetry.hardwareId}:${telemetry.bootId}:${telemetry.sampleSequence}`;
    if (lastSampleIdentity.current === identity) return;
    const now = Date.now();
    // Throttle samples
    if (now - lastSampleTimeRef.current < SAMPLE_INTERVAL_MS && accumulator.sampleCount > 0) {
      return;
    }

    lastSampleTimeRef.current = now;
    lastSampleIdentity.current = identity;

    // Add reading to accumulator
    setAccumulator((prev) => {
      const updated = addReadingToDailyAccumulator({ ...prev, deviceId: telemetry.deviceId }, telemetry, new Date(now).toISOString(), getPlantTargets(targetPlant, new Date(now)));
      if (updated.sampleCount === prev.sampleCount) return prev;
      void AsyncStorage.setItem(accumCacheKey, JSON.stringify(updated)).catch(() => {});
      return updated;
    });


  }, [
    telemetry,
    isOffline,
    loadedAccumulatorKey,
    todayDateString,
    accumCacheKey,
    accumulator,
    options.enabled,
    options.plantId,
    options.plantName,
    options.zone,
    deviceId,
    user,
    userId,
    userEmail,
    isCurrent,
    thresholds,
  ]);

  // Move to the new farm day before attempting any network operation.
  useEffect(() => {
    if (!user?.id || user.role === 'customer') return;
    const canUpload = options.backgroundSync ?? options.enabled !== false;
    let disposed = false;
    let ticking = false;
    const tick = async () => {
      const date = getFarmDateString(new Date(), targetContext.timeZone);
      if (date !== todayDateString) {
        setTodayDateString(date);
        return;
      }
      if (ticking || disposed || loadedAccumulatorKey !== accumCacheKey || !isCurrent()) return;
      ticking = true;
      try {
        const accumPrefix = ACCUM_CACHE_PREFIX + userId + ':';
        const manualPrefix = MANUAL_CACHE_PREFIX + userId + ':';
        const keys = await AsyncStorage.getAllKeys();
        const pending: Record<string, DailySensorLogRecord> = {};
        const uploads: Array<() => Promise<void>> = [];
        for (const key of keys) {
          if (disposed || !isCurrent()) break;
          if (key.startsWith(manualPrefix)) {
            const value = await AsyncStorage.getItem(key);
            if (!value) continue;
            let entry: DailySensorLogRecord;
            try { entry = JSON.parse(value); } catch { continue; }
            if (entry.userId !== userId || !entry.plantId || !hasDailySensorReadings(entry.readings)) continue;
            const id = recordKey(entry.plantId, entry.dateString);
            if (key !== manualPrefix + id) continue;
            entry = currentDailySensorRecord(entry);
            pending[id] = entry;
            uploads.push(async () => {
              await syncRecordToFirestore(entry);
              // A more recent manual save may have replaced this entry in the meantime.
              if (await AsyncStorage.getItem(key) === value) await AsyncStorage.removeItem(key);
            });
            continue;
          }
          if (!key.startsWith(accumPrefix)) continue;
          const value = await AsyncStorage.getItem(key);
          if (!value) continue;
          let saved: DailySensorAccumulator;
          try { saved = JSON.parse(value); } catch { continue; }
          if (!saved?.sampleCount || !saved.plantId || !saved.deviceId ||
              key !== accumPrefix + saved.plantId + ':' + saved.deviceId + ':' + saved.dateString) continue;
          const signature = saved.sampleCount + ':' + saved.lastSampleAt;
          const ackKey = ACK_CACHE_PREFIX + key;
          if (await AsyncStorage.getItem(ackKey) === signature) continue;
          const record = computeDailyAveragesFromAccumulator(saved, { userId, userEmail, thresholds });
          if (!hasDailySensorReadings(record.readings)) continue;
          const recordId = recordKey(saved.plantId, saved.dateString);
          if (!pending[recordId] || shouldReplaceDailyReading(record, pending[recordId])) pending[recordId] = record;
          if (key === accumCacheKey && Date.now() - lastSyncTimeRef.current < CLOUD_SYNC_INTERVAL_MS) continue;
          uploads.push(async () => {
            await syncRecordToFirestore(record);
            await AsyncStorage.setItem(ackKey, signature);
            if (key === accumCacheKey) lastSyncTimeRef.current = Date.now();
          });
        }
        if (!disposed && isCurrent()) setPendingCache({ key: recordsCacheKey, records: pending });
        for (const upload of canUpload ? uploads : []) {
          if (disposed || !isCurrent()) break;
          try { await upload(); }
          catch { /* Leave the failed entry pending and continue to independent records. */ }
        }
      } catch {
        // Records are still on the device. Try again on the next tick or resume.
      } finally { ticking = false; }
    };
    void tick();
    const timer = setInterval(() => { void tick(); }, 30_000);
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void tick(); });
    return () => { disposed = true; clearInterval(timer); subscription.remove(); };
  }, [options.enabled, options.backgroundSync, user?.id, user?.role, loadedAccumulatorKey, accumCacheKey, todayDateString, userId, userEmail,
      thresholds, syncRecordToFirestore, targetContext.timeZone, isCurrent, recordsCacheKey]);

  // 6. Manual trigger function to immediately store today's average in Firestore
  const syncTodayToFirestore = useCallback(async () => {
    if (loadedAccumulatorKey !== accumCacheKey ||
      accumulator.plantId !== options.plantId || accumulator.dateString !== getFarmDateString(new Date(), targetContext.timeZone)) {
      throw new Error('Waiting for the plant sensor log to load.');
    }
    if (!user?.id || !isCurrent()) throw new Error('Sign in before saving sensor data.');
    let currentAccumulator = accumulator;
    if (telemetry && !isOffline) {
      const identity = telemetry.hardwareId + ':' + telemetry.bootId + ':' + telemetry.sampleSequence;
      if (lastSampleIdentity.current !== identity) {
        currentAccumulator = addReadingToDailyAccumulator({ ...accumulator, deviceId: telemetry.deviceId }, telemetry, new Date().toISOString(), getPlantTargets(targetPlant));
        lastSampleIdentity.current = identity;
        lastSampleTimeRef.current = Date.now();
        setAccumulator(currentAccumulator);
        await AsyncStorage.setItem(accumCacheKey, JSON.stringify(currentAccumulator));
      }
    }
    let currentRecord = computeDailyAveragesFromAccumulator(currentAccumulator, {
      userId,
      userEmail,
      thresholds,
    });
    if (!currentRecord.sampleCount || !hasDailySensorReadings(currentRecord.readings)) {
      const candidates = Object.values(dailyRecordsMap);
      // Read saved averages even when the sensor itself is powered off.
      if (telemetry?.deviceId === deviceId && telemetry.lastSensorTimestamp) {
        const sampleDate = new Date(telemetry.lastSensorTimestamp);
        const cachedAccumulator = addReadingToDailyAccumulator(createEmptyDailyAccumulator(getFarmDateString(sampleDate, targetContext.timeZone), {
          plantId: options.plantId, plantName: options.plantName, zone: options.zone, deviceId,
        }), telemetry, sampleDate.toISOString(), getPlantTargets(targetPlant, sampleDate));
        candidates.push(computeDailyAveragesFromAccumulator(cachedAccumulator, { userId, userEmail, thresholds }));
      }
      if (!getLatestStoredPlantReading(candidates, userId, options.plantId || '', deviceId)) {
        for (const name of ['daily_sensor_logs', 'plant_daily_logs']) {
          try {
            const snapshot = await getDocs(query(collection(db, name), where('userId', '==', userId), where('plantId', '==', options.plantId)));
            snapshot.forEach(entry => {
              const saved = readSavedDailyRecord(entry);
              if (saved) candidates.push(saved);
            });
          } catch { /* A stored record can still be used offline. */ }
        }
      }
      const stored = getLatestStoredPlantReading(candidates, userId, options.plantId || '', deviceId);
      if (!stored) throw new Error('No saved sensor readings are available for this plant and sensor set yet.');
      currentRecord = { ...stored, notes: 'Sensor unavailable. Using saved readings from ' + stored.timestamp + '. ' + (stored.notes || '') };
    }
    if (isOffline && !currentRecord.notes?.startsWith('Sensor unavailable.')) {
      currentRecord = { ...currentRecord, notes: 'Sensor unavailable. Using saved readings from ' + currentRecord.timestamp + '. ' + (currentRecord.notes || '') };
    }
    if (!isCurrent()) throw new Error('The sign-in session changed.');
    if (!currentRecord.plantId) throw new Error('Select a plant before saving a sensor log.');
    const key = MANUAL_CACHE_PREFIX + userId + ':' + recordKey(currentRecord.plantId, currentRecord.dateString);
    const pending = currentDailySensorRecord({ ...currentRecord, isFirestoreSynced: false });
    await AsyncStorage.setItem(key, JSON.stringify(pending));
    if (!isCurrent()) throw new Error('The sign-in session changed.');
    const recordId = recordKey(currentRecord.plantId, currentRecord.dateString);
    setPendingCache(previous => ({ key: recordsCacheKey, records: {
      ...(previous.key === recordsCacheKey ? previous.records : {}), [recordId]: pending,
    } }));
    return pending;
  }, [accumulator, userId, userEmail, options.plantId, loadedAccumulatorKey, accumCacheKey, thresholds, telemetry,
      isOffline, user?.id, dailyRecordsMap, deviceId, options.plantName, options.zone, isCurrent, targetPlant, targetContext.timeZone, recordsCacheKey]);

  const effectiveDailyRecordsMap = useMemo(() => {
    const records = {
      ...dailyRecordsMap,
    };
    const local = {
      ...(pendingCache.key === recordsCacheKey ? pendingCache.records : {}),
      ...(accumulator.sampleCount > 0 && accumulator.plantId && loadedAccumulatorKey === accumCacheKey
        ? { [recordKey(accumulator.plantId, todayDateString)]: todayRecord } : {}),
    };
    for (const [key, record] of Object.entries(local)) {
      if (record.userId === userId && (!records[key] || shouldReplaceDailyReading(record, records[key]))) records[key] = record;
    }
    return records;
  }, [dailyRecordsMap, pendingCache, recordsCacheKey, todayDateString, todayRecord, accumulator, loadedAccumulatorKey, accumCacheKey, userId]);

  return {
    todayDateString,
    todayRecord: loadedAccumulatorKey === accumCacheKey ? todayRecord : computeDailyAveragesFromAccumulator(createEmptyDailyAccumulator(todayDateString), { userId, userEmail, thresholds }),
    liveReading: isOffline ? null : telemetry,
    sampleCount: (loadedAccumulatorKey === accumCacheKey ? accumulator.sampleCount : 0) || effectiveDailyRecordsMap[recordKey(options.plantId || '', todayDateString)]?.sampleCount || 0,
    accumulator,
    dailyRecordsMap: effectiveDailyRecordsMap,
    isSyncing,
    lastSyncedAt,
    syncError,
    isOffline,
    connectionStatus: cloudAvailable || localAvailable ? 'connected' : 'waiting',
    connectionError: error,
    syncTodayToFirestore,
  };
}
