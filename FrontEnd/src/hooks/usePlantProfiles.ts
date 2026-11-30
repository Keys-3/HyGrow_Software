import { updateLogPhoto } from '../services/updateLogPhoto';
import { restoreLogPhotos, logPhotoTimestamp } from '../utils/restoreLogPhotos';
import { getFarmDateString, getPlantTargets, validateThresholdPolicy } from '../utils/plantThresholds';
import { cleanFirestorePayload } from '../utils/firestorePayload';
import { useCallback, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';
import {
  collection,
  doc,
  getDocs,
  getDocsFromServer,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  writeBatch,
  addDoc,
  setDoc,
  deleteDoc,
} from 'firebase/firestore';
import { auth, db } from '../../firebase';
import { persistLogPhoto, stageLogPhoto, stageLogPhotoDeletion } from '../services/plantLogPhotos';
import useAppStore from '../store/useAppStore';
import {
  INITIAL_PLANT_PROFILES,
  METHI_PROFILE,
  PlantProfile,
  PlantSensorReadingRecord,
  PlantGrowthPhotoRecord,
  PlantDailyLogRecord,
  buildRecordedPlantDailyLogs,
  filterPlantDailyLogs,
  getMonitoredPlant,
  calculatePlantProfileStats,
  PlantProfileSummaryStats,
} from '../utils/plantProfileData';
import { PlantLogReading } from '../utils/plantLogUtils';
import { DEFAULT_SENSOR_SETS, getAssignedSensorSetForPlant, SensorSet } from '../utils/sensorSets';
import { shouldReplaceDailyReading } from '../utils/dailySensorAveraging';

const PROFILES_CACHE_KEY_PREFIX = 'hygrow_plant_profiles_cache:';
const PLANT_PHOTOS_CACHE_PREFIX = 'hygrow_plant_photos_cache:';
const PLANT_DAILY_LOGS_CACHE_PREFIX = 'hygrow_plant_daily_logs_cache:';
const DELETED_PLANT_IDS_KEY_PREFIX = 'hygrow_deleted_plant_ids:';

import { useDailySensorLogger } from './useDailySensorLogger';

type ProfileChange = { id: string; profile: PlantProfile | null; create?: boolean };
const pendingProfilePrefix = (uid: string) => 'hygrow_pending_profiles:' + encodeURIComponent(uid) + ':';
const pendingProfileKey = (uid: string, id: string) => pendingProfilePrefix(uid) + encodeURIComponent(id);
const profileListeners = new Map<string, Set<(change: ProfileChange) => void>>();
const profileDrains = new Set<string>();
const logDeleteDrains = new Set<string>();
const pendingLogDeletePrefix = (uid: string) => 'hygrow_pending_log_deletes:' + encodeURIComponent(uid) + ':';

async function drainLogDeletes(uid: string) {
  const session = auth.currentUser;
  const current = () => session?.uid === uid && auth.currentUser === session && useAppStore.getState().user?.id === uid;
  if (!current() || logDeleteDrains.has(uid)) return;
  logDeleteDrains.add(uid);
  try {
    const prefix = pendingLogDeletePrefix(uid);
    const keys = (await AsyncStorage.getAllKeys()).filter(key => key.startsWith(prefix));
    for (const key of keys) {
      if (!current()) break;
      try {
        const saved = await AsyncStorage.getItem(key);
        if (!saved) continue;
        const { plantId, dateString } = JSON.parse(saved);
        if (typeof plantId !== 'string' || (dateString && !/^\d{4}-\d{2}-\d{2}$/.test(dateString))) continue;
        const stillDeleted = async () => {
          const tombstones = JSON.parse(await AsyncStorage.getItem('hygrow_deleted_log_days:' + uid) || '{}');
          return Boolean(tombstones[plantId + '_' + (dateString || 'all')]);
        };
        for (const name of ['plant_daily_logs', 'daily_sensor_logs', 'plant_logs']) {
          if (!await stillDeleted()) break;
          const records = await getDocsFromServer(query(collection(db, name), where('userId', '==', uid), where('plantId', '==', plantId)));
          if (!current()) return;
          const matching = records.docs.filter(entry => {
            const data = entry.data();
            const date = data.dateString || data.date || logPhotoTimestamp(data.timestamp)?.slice(0, 10);
            return data.userId === uid && (!dateString || date === dateString);
          });
          // Each log can carry ten chunks and one photo metadata document.
          const batchSize = name === 'plant_logs' ? 40 : 400;
          for (let offset = 0; offset < matching.length; offset += batchSize) {
            if (!await stillDeleted()) break;
            if (!current()) return;
            const entries = matching.slice(offset, offset + batchSize);
            const photos = await Promise.all(entries.map(entry => entry.data().imageUrl ? stageLogPhotoDeletion(entry.data().imageUrl) : null));
            if (!await stillDeleted()) break;
            if (!current()) return;
            const batch = writeBatch(db);
            entries.forEach(entry => batch.delete(entry.ref));
            photos.forEach(photo => photo?.write(batch));
            await batch.commit();
            await Promise.allSettled(photos.map(photo => photo?.clearCache()));
          }
        }
        if (current() && await AsyncStorage.getItem(key) === saved) await AsyncStorage.removeItem(key);
      } catch (error) {
        console.warn('A plant log deletion will retry when connected:', error);
      }
    }
  } finally {
    logDeleteDrains.delete(uid);
  }
}

async function readPendingProfiles(uid: string): Promise<ProfileChange[]> {
  const keys = (await AsyncStorage.getAllKeys()).filter(key => key.startsWith(pendingProfilePrefix(uid)));
  const changes = await Promise.all(keys.map(async key => {
    const value = await AsyncStorage.getItem(key);
    if (!value) return null;
    try {
      const change = JSON.parse(value) as ProfileChange;
      return key === pendingProfileKey(uid, change.id) && (!change.profile || change.profile.id === change.id) ? change : null;
    } catch { return null; }
  }));
  return changes.filter(change => change !== null);
}

function mergeProfiles(profiles: PlantProfile[], pending: ProfileChange[], deleted: Record<string, boolean>) {
  const profilesById = new Map(profiles.filter(profile => profile?.id && !deleted[profile.id]).map(profile => [profile.id, profile]));
  for (const change of pending) {
    if (change.profile && !deleted[change.id]) profilesById.set(change.id, change.profile);
    else profilesById.delete(change.id);
  }
  return [...profilesById.values()];
}

async function drainProfiles(uid: string, email: string) {
  const session = auth.currentUser;
  const current = () => session?.uid === uid && auth.currentUser === session && useAppStore.getState().user?.id === uid;
  if (!current() || profileDrains.has(uid)) return;
  profileDrains.add(uid);
  try {
    for (const change of await readPendingProfiles(uid)) {
      if (!current()) break;
      const key = pendingProfileKey(uid, change.id);
      const saved = JSON.stringify(change);
      const ref = doc(db, 'plant_profiles', uid + '_' + change.id);
      if (change.profile) {
        await setDoc(ref, cleanFirestorePayload({
          ...change.profile, userId: uid, userEmail: email,
          ...(change.create ? { createdAt: serverTimestamp() } : {}),
          updatedAt: serverTimestamp(),
        }), { merge: true });
      } else {
        await deleteDoc(ref);
        const owned = await getDocsFromServer(query(collection(db, 'plant_profiles'), where('userId', '==', uid)));
        if (!current()) break;
        await Promise.all(owned.docs.filter(entry => entry.id === change.id).map(entry => deleteDoc(entry.ref)));
      }
      if (current() && await AsyncStorage.getItem(key) === saved) await AsyncStorage.removeItem(key);
    }
  } catch (error) {
    console.warn('Plant changes will retry when connected:', error);
  } finally {
    profileDrains.delete(uid);
  }
}


export function usePlantProfiles(options: { dailyAveragesMap?: Record<string, any>; automaticLogging?: boolean } = {}) {
  const user = useAppStore((state) => state.user);
  const sensorSets = useAppStore((state) => state.sensorSets);
  const activeSensorSetId = useAppStore((state) => options.automaticLogging ? state.activeSensorSetId : undefined);
  const userId = user?.id || '';
  const session = auth.currentUser;
  const sessionCurrent = useCallback(() => Boolean(userId && session?.uid === userId &&
    auth.currentUser === session && useAppStore.getState().user?.id === userId), [session, userId]);
  const profilesCacheKey = `${PROFILES_CACHE_KEY_PREFIX}${userId}`;
  const plantDailyLogsCacheKey = `${PLANT_DAILY_LOGS_CACHE_PREFIX}${userId}`;
  const deletedPlantIdsKey = `${DELETED_PLANT_IDS_KEY_PREFIX}${userId}`;

  const [cacheOwner, setCacheOwner] = useState(userId);
  const [scopedProfiles, setProfiles] = useState<PlantProfile[]>([]);
  const [scopedActivePlant, setActivePlantId] = useState<string>('');
  const [scopedPhotos, setCustomPhotos] = useState<Record<string, PlantGrowthPhotoRecord[]>>({});
  const [scopedDailyLogs, setPlantDailyLogsMap] = useState<Record<string, PlantDailyLogRecord>>({});
  const [loadingCache, setLoading] = useState(true);
  const [scopedDeletedDays, setDeletedDays] = useState<Record<string, boolean>>({});
  const ownedCache = cacheOwner === userId;
  const profiles = ownedCache ? scopedProfiles : [];
  const activePlantId = ownedCache ? scopedActivePlant : '';
  const plantDailyLogsMap = ownedCache ? scopedDailyLogs : {};
  const customPhotos = ownedCache ? scopedPhotos : {};
  const deletedDays = ownedCache ? scopedDeletedDays : {};
  const loading = !ownedCache || loadingCache;
  const deletedDaysKey = 'hygrow_deleted_log_days:' + userId;

  const [scopedDeletedPlants, setDeletedPlantIds] = useState<Record<string, boolean>>({});
  const deletedPlantIds = ownedCache ? scopedDeletedPlants : {};
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    if (!userId || user?.role === 'customer') {
      setCacheOwner(userId);
      setProfiles([]);
      setActivePlantId('');
      setDeletedPlantIds({});
      setDeletedDays({});
      setCustomPhotos({});
      setPlantDailyLogsMap({});
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    const read = async (key: string) => {
      try { return JSON.parse(await AsyncStorage.getItem(key) || 'null'); }
      catch { return null; }
    };
    void Promise.all([
      read(profilesCacheKey), read(deletedPlantIdsKey), read(deletedDaysKey),
      read(PLANT_PHOTOS_CACHE_PREFIX + userId), read(plantDailyLogsCacheKey), readPendingProfiles(userId).catch(() => []),
    ]).then(([stored, deletedPlants, days, photos, dailyLogs, edits]) => {
      if (!active || !sessionCurrent()) return;
      const deleted = deletedPlants || {};
      const visible = mergeProfiles(Array.isArray(stored) ? stored : [], edits, deleted);
      setProfiles(visible);
      setDeletedPlantIds(deleted);
      setDeletedDays(days || {});
      const entries = Object.values(photos || {}).flat().filter((entry: any) => entry && typeof entry.id === 'string') as PlantGrowthPhotoRecord[];
      setCustomPhotos(restoreLogPhotos({}, entries.map(entry => ({ id: entry.id, data: () => entry })), false));
      setPlantDailyLogsMap(dailyLogs && typeof dailyLogs === 'object' ? dailyLogs : {});
      setActivePlantId(visible[0]?.id || '');
      setCacheOwner(userId);
      setLoading(false);
    });

    return () => { active = false; };
  }, [profilesCacheKey, plantDailyLogsCacheKey, deletedPlantIdsKey, deletedDaysKey, userId, user?.role, sessionCurrent]);

  const enqueueProfile = useCallback(async (change: ProfileChange) => {
    if (!sessionCurrent()) throw new Error('Sign in to edit a plant profile.');
    const key = pendingProfileKey(userId, change.id);
    const old = await AsyncStorage.getItem(key);
    if (old && change.profile) {
      try { change = { ...change, create: change.create || Boolean(JSON.parse(old).create) }; }
      catch { /* A new valid edit replaces a damaged queue entry. */ }
    }
    await AsyncStorage.setItem(key, JSON.stringify(change));
    if (!sessionCurrent()) throw new Error('The sign-in session changed.');
    profileListeners.get(userId)?.forEach(listener => listener(change));
    void drainProfiles(userId, user?.email || '');
  }, [sessionCurrent, userId, user?.email]);

  useEffect(() => {
    if (!userId || user?.role === 'customer') return;
    const listeners = profileListeners.get(userId) || new Set<(change: ProfileChange) => void>();
    const listener = (change: ProfileChange) => {
      if (!sessionCurrent()) return;
      setProfiles(previous => change.profile
        ? [change.profile, ...previous.filter(profile => profile.id !== change.id)]
        : previous.filter(profile => profile.id !== change.id));
    };
    listeners.add(listener);
    profileListeners.set(userId, listeners);
    const drain = () => {
      void drainProfiles(userId, user?.email || '');
      void drainLogDeletes(userId).catch(error => console.warn('Could not load pending log deletions:', error));
    };
    drain();
    const timer = setInterval(drain, 30_000);
    const resume = AppState.addEventListener('change', state => { if (state === 'active') drain(); });
    return () => {
      listeners.delete(listener);
      if (!listeners.size) profileListeners.delete(userId);
      clearInterval(timer);
      resume.remove();
    };
  }, [userId, user?.role, user?.email, sessionCurrent]);

  useEffect(() => {
    if (loading || !userId || user?.role === 'customer' || options.automaticLogging || !sessionCurrent()) return;
    let disposed = false;
    const migrating = new Set<string>();
    const stop = onSnapshot(query(collection(db, 'plant_logs'), where('userId', '==', userId)), { includeMetadataChanges: true }, (snapshot) => {
      if (disposed || !sessionCurrent()) return;
      const ownedPhotos = snapshot.docs.filter(entry => entry.data().userId === userId);
      ownedPhotos.forEach((entry) => {
        const data = entry.data();
        if (!data.plantId || data.isDailyAverageSummary) return;
        if (data.imageUrl && !/^https:\/\//.test(data.imageUrl) && !data.imageUrl.startsWith('hygrow-photo:') && !migrating.has(entry.id)) {
          migrating.add(entry.id);
          void persistLogPhoto(userId, entry.id, data.imageUrl).then(async (imageUrl) => {
            if (!disposed && sessionCurrent()) await setDoc(entry.ref, { imageUrl }, { merge: true });
          }).catch(() => { migrating.delete(entry.id); });
        }
      });
      setCustomPhotos(previous => {
        const photos = restoreLogPhotos(previous, ownedPhotos, snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites);
        void AsyncStorage.setItem(PLANT_PHOTOS_CACHE_PREFIX + userId, JSON.stringify(photos)).catch(error => console.warn('Could not cache photo references:', error));
        return photos;
      });
    }, (error) => console.warn('Could not restore saved plant photos:', error));
    return () => { disposed = true; stop(); };
  }, [loading, userId, user?.role, options.automaticLogging, sessionCurrent]);

  // Firestore sync for plant_profiles
  useEffect(() => {
    if (loading || !userId || user?.role === 'customer' || !sessionCurrent()) return;
    let active = true;
    let revision = 0;
    let unsubscribe = () => {};
    try {
      const q = query(collection(db, 'plant_profiles'), where('userId', '==', userId));
      unsubscribe = onSnapshot(
        q,
        { includeMetadataChanges: true },
        async (snapshot) => {
          if (!active || !sessionCurrent() || snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
          const currentRevision = ++revision;
          const remoteList: PlantProfile[] = [];
          snapshot.forEach((docSnap) => {
            const data = docSnap.data();
            if (data.userId !== userId) return;
            const profId = data.id || docSnap.id.replace(userId + '_', '');
            if (deletedPlantIds[profId]) return;
            const defaultProfile = INITIAL_PLANT_PROFILES.find((item) => item.id === profId);
            remoteList.push({
              id: profId,
              name: data.name,
              variety: data.variety || '',
              zone: data.zone || '',
              zoneId: data.zoneId || defaultProfile?.zoneId || 'zone-a',
              category: data.category || 'Produce',
              growingSystem: data.growingSystem || defaultProfile?.growingSystem || 'NFT (Nutrient Film Technique)',
              sensorSetId: data.sensorSetId || defaultProfile?.sensorSetId || 'set-main',
              sensorIds: data.sensorIds || defaultProfile?.sensorIds,
              plantingDate: data.plantingDate || new Date().toISOString(),
              currentStage: data.currentStage || 'Vegetative',
              harvestCycleDays: data.harvestCycleDays || 45,
              imageUrl: defaultProfile?.imageUrl || data.imageUrl || '',
              notes: data.notes || '',
              thresholdPolicy: data.thresholdPolicy,
              optimalThresholds: data.optimalThresholds || {
                temperature: { min: 20, max: 25 },
                humidity: { min: 55, max: 70 },
                ph: { min: 5.8, max: 6.3 },
                tds: { min: 650, max: 900 },
                waterTemp: { min: 19, max: 22 },
              },
            });
          });

          try {
            const pending = await readPendingProfiles(userId);
            if (!active || !sessionCurrent() || revision !== currentRevision) return;
            const visible = mergeProfiles(remoteList, pending, deletedPlantIds);
            setProfiles(visible);
            // Persist confirmed cloud data; outstanding edits have their own durable entries.
            await AsyncStorage.setItem(profilesCacheKey, JSON.stringify(visible));
          } catch (error) {
            console.warn('Could not cache confirmed plant profiles:', error);
          }
        },
        (err) => {
          console.warn('[usePlantProfiles] Firestore profiles error, using local:', err);
        }
      );
    } catch (e) {
      console.warn('[usePlantProfiles] Listener init warning:', e);
    }

    return () => { active = false; unsubscribe(); };
  }, [loading, userId, user?.role, profilesCacheKey, deletedPlantIds, sessionCurrent]);

  // Firestore sync for plant_daily_logs
  useEffect(() => {
    if (loading || !userId || user?.role === 'customer' || options.automaticLogging || !sessionCurrent()) return;
    let active = true;
    let unsubscribe = () => {};
    try {
      const q = query(collection(db, 'plant_daily_logs'), where('userId', '==', userId));
      unsubscribe = onSnapshot(
        q,
        { includeMetadataChanges: true },
        (snapshot) => {
          if (!active || !sessionCurrent() || snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
          const remoteRecords: Record<string, PlantDailyLogRecord> = {};
          snapshot.forEach((docSnap) => {
            const data = docSnap.data();
            if (data.userId !== userId || !data.plantId || data.isSimulated || data.source === 'simulated') return;
            const recKey = docSnap.id;
            remoteRecords[recKey] = {
              id: docSnap.id,
              plantId: data.plantId,
              cropName: data.cropName,
              variety: data.variety,
              dayNumber: data.dayNumber || 1,
              dateString: data.dateString,
              formattedDate: data.formattedDate,
              timestamp: logPhotoTimestamp(data.timestamp) || logPhotoTimestamp(data.createdAt) || new Date().toISOString(),
              season: data.season || 'Winter',
              stage: data.stage || 'Vegetative',
              sensorSetId: data.sensorSetId,
              thresholdContext: data.thresholdContext,
              zone: data.zone,
              zoneId: data.zoneId,
              growingSystem: data.growingSystem,
              source: data.source || 'cloud',
              loggingStatus: data.loggingStatus || 'complete',
              isSimulated: Boolean(data.isSimulated),
              readings: data.readings,
              minReadings: data.minReadings,
              maxReadings: data.maxReadings,
              isOptimal: Boolean(data.isOptimal),
              photos: data.photos || [],
              notes: data.notes,
              isAutomatedDailyAvg: true,
              sampleCount: data.sampleCount || 1,
              sensorStatuses: data.sensorStatuses,
              missingMetrics: data.missingMetrics,
              isFirestoreSynced: true,
              lastFetchedAt: data.lastFetchedAt,
            };
          });

          setPlantDailyLogsMap(remoteRecords);
          void AsyncStorage.setItem(plantDailyLogsCacheKey, JSON.stringify(remoteRecords)).catch(error => console.warn('Could not cache daily logs:', error));
        },
        (err) => {
          console.warn('[usePlantProfiles] plant_daily_logs query warning:', err);
        }
      );
    } catch (e) {
      console.warn('[usePlantProfiles] plant_daily_logs listener warning:', e);
    }

    return () => { active = false; unsubscribe(); };
  }, [loading, userId, user?.role, plantDailyLogsCacheKey, options.automaticLogging, sessionCurrent]);

  const loggingSet = sensorSets.find(set => set.id === activeSensorSetId) ?? sensorSets[0];
  const monitoredPlant = options.automaticLogging ? getMonitoredPlant(profiles, loggingSet) : undefined;
  const viewedPlant =
    profiles.find((profile) => profile.id === activePlantId) ||
    profiles.find(
      (profile) =>
        profile.id === 'plant-methi' ||
        profile.name?.trim().toLowerCase().includes('methi') ||
        profile.name?.trim().toLowerCase().includes('fenugreek') ||
        profile.variety?.trim().toLowerCase().includes('fenugreek')
    ) ||
    profiles[0] ||
    METHI_PROFILE;
  const sensorPlant = options.automaticLogging ? monitoredPlant ?? METHI_PROFILE : viewedPlant;
  const dailyLogger = useDailySensorLogger({
    plantId: options.automaticLogging ? monitoredPlant?.id : profiles.length ? sensorPlant.id : undefined,
    plantName: sensorPlant.name,
    plantCategory: sensorPlant.category,
    thresholdPolicy: sensorPlant.thresholdPolicy,
    sensorSetId: options.automaticLogging ? loggingSet?.id : sensorPlant.sensorSetId,
    zone: sensorPlant.zone,
    backgroundSync: options.automaticLogging === true && !loading,
    enabled: options.automaticLogging === true && !loading && Boolean(userId && monitoredPlant) && user?.role !== 'customer' && !deletedDays[sensorPlant.id + '_all'],
  });

  // Active plant profile
  const activeProfile = useMemo(() => {
    return profiles.find((p) => p.id === activePlantId) || profiles[0] || INITIAL_PLANT_PROFILES[0];
  }, [profiles, activePlantId]);

  // Growth photos for activeProfile (curated milestones + any user custom uploads)
  const activePlantGrowthPhotos = useMemo(() => {
    const baseMilestones: PlantGrowthPhotoRecord[] = [];
    const added = customPhotos[activeProfile.id] || [];
    return [...added, ...baseMilestones].sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );
  }, [activeProfile, customPhotos, sensorPlant.id]);

  const mergedDailyLogsMap = useMemo(() => {
    const records: Record<string, any> = {};
    for (const record of Object.values({ ...options.dailyAveragesMap, ...plantDailyLogsMap }).concat(Object.values(dailyLogger.dailyRecordsMap))) {
      if (!record?.plantId || !record.dateString || record.isSimulated || record.source === 'simulated') continue;
      const key = record.plantId + '_' + record.dateString;
      if (!records[key] || shouldReplaceDailyReading(record, records[key])) records[key] = record;
    }
    return records;
  }, [options.dailyAveragesMap, plantDailyLogsMap, dailyLogger.dailyRecordsMap]);

  // Saved daily readings and manual entries, with deletion markers applied.
  const activePlantDailyLogs = useMemo(() => {
    return buildRecordedPlantDailyLogs(activeProfile, activePlantGrowthPhotos, mergedDailyLogsMap, deletedDays);
  }, [activeProfile, activePlantGrowthPhotos, mergedDailyLogsMap, deletedDays]);

  const activePlantAnnualReadings = useMemo(() => activePlantDailyLogs.map((record, index) => ({
    ...record.readings,
    id: record.id,
    plantId: record.plantId,
    timestamp: record.timestamp,
    season: record.season,
    stage: record.stage,
    weekNumber: index + 1,
    isOptimal: record.isOptimal,
  } as PlantSensorReadingRecord)), [activePlantDailyLogs]);

  // Active plant statistics
  const activePlantStats: PlantProfileSummaryStats = useMemo(() => {
    return calculatePlantProfileStats(activePlantAnnualReadings, activePlantGrowthPhotos.filter((entry) => entry.imageUrl), activeProfile);
  }, [activePlantAnnualReadings, activePlantGrowthPhotos, activeProfile]);

  const syncPlantTargets = useCallback(async (profile: PlantProfile) => {
    if (profile.thresholdPolicy) validateThresholdPolicy(profile.thresholdPolicy);
    const store = useAppStore.getState();
    const set = store.sensorSets.find((item) => item.id === profile.sensorSetId);
    if (!set) return;
    const targets = getPlantTargets(profile);
    void store.saveSensorSet({ ...set, crop: profile.name, plantCategory: profile.category, activePlantId: profile.id,
      thresholdPolicy: profile.thresholdPolicy || { mode: 'automatic', dayStartHour: 6, nightStartHour: 18, timeZone: 'Asia/Kolkata' }, thresholds: targets.day }).catch(error => console.warn('Sensor settings will remain on this device:', error));
  }, []);

  // 1. Assign or change sensor set on a plant profile (Preserves historical sensor assignments)
  const assignSensorSetToPlant = useCallback(
    async (plantId: string, newSensorSetId: string): Promise<boolean> => {
      const targetSet = sensorSets.find((s) => s.id === newSensorSetId);
      if (!targetSet) {
        console.warn(`[usePlantProfiles] Sensor set ${newSensorSetId} not found.`);
        return false;
      }

      const updatedProfiles = profiles.map((p) => {
        if (p.id === plantId) {
          return {
            ...p,
            sensorSetId: targetSet.id,
            zone: targetSet.zone,
            zoneId: targetSet.zoneId || 'zone-a',
            growingSystem: targetSet.growingSystem || p.growingSystem,
            sensorIds: targetSet.sensorIds || p.sensorIds,
          };
        }
        return p;
      });

      const updatedProfile = updatedProfiles.find(profile => profile.id === plantId);
      if (!updatedProfile) return false;
      await enqueueProfile({ id: plantId, profile: updatedProfile });
      await syncPlantTargets(updatedProfile);
      return true;
    },
    [profiles, sensorSets, enqueueProfile, syncPlantTargets]
  );

  const deletePlantRecords = useCallback(async (plantId: string, dateString?: string) => {
    if (!sessionCurrent()) throw new Error('Sign in before deleting plant records.');
    const key = plantId + '_' + (dateString || 'all');
    const deleted = { ...deletedDays, [key]: true };
    await AsyncStorage.setItem(deletedDaysKey, JSON.stringify(deleted));
    await AsyncStorage.setItem(pendingLogDeletePrefix(userId) + encodeURIComponent(key), JSON.stringify({ plantId, dateString }));
    if (!sessionCurrent()) throw new Error('The sign-in session changed.');
    setDeletedDays(deleted);
    void drainLogDeletes(userId).catch(error => console.warn('Could not load pending log deletions:', error));

    setPlantDailyLogsMap((previous) => {
      const updated = Object.fromEntries(Object.entries(previous).filter(([, record]) =>
        record.plantId !== plantId || (dateString && record.dateString !== dateString)));
      void AsyncStorage.setItem(plantDailyLogsCacheKey, JSON.stringify(updated));
      return updated;
    });
    setCustomPhotos((previous) => {
      const updated = { ...previous, [plantId]: (previous[plantId] || []).filter((entry) =>
        dateString && (entry.dateString || entry.timestamp.slice(0, 10)) !== dateString) };
      void AsyncStorage.setItem(PLANT_PHOTOS_CACHE_PREFIX + userId, JSON.stringify(updated));
      return updated;
    });
    return true;
  }, [userId, deletedDays, deletedDaysKey, plantDailyLogsCacheKey, sessionCurrent]);

  const deleteDailyLog = useCallback((plantId: string, dateString: string, _logId?: string) =>
    deletePlantRecords(plantId, dateString), [deletePlantRecords]);
  const deleteEntirePlantHistory = useCallback((plantId: string) =>
    deletePlantRecords(plantId), [deletePlantRecords]);

  // 2. Delete plant profile entirely (from profiles list, Firestore, daily logs, annual data, and photos)
  const deletePlantProfileEntirely = useCallback(
    async (plantId: string): Promise<boolean> => {
      if (!sessionCurrent()) throw new Error('Sign in before deleting a plant profile.');
      const updatedDeleted = { ...deletedPlantIds, [plantId]: true };
      setDeletedPlantIds(updatedDeleted);
      await AsyncStorage.setItem(deletedPlantIdsKey, JSON.stringify(updatedDeleted));

      await enqueueProfile({ id: plantId, profile: null });
      if (!sessionCurrent()) throw new Error('The sign-in session changed.');
      await deletePlantRecords(plantId);

      const remainingProfiles = profiles.filter((p) => p.id !== plantId);
      setProfiles(remainingProfiles);
      await AsyncStorage.setItem(profilesCacheKey, JSON.stringify(remainingProfiles));

      if (activePlantId === plantId && remainingProfiles.length > 0) {
        setActivePlantId(remainingProfiles[0].id);
      }

      setCustomPhotos((previous) => {
        const updated = { ...previous };
        delete updated[plantId];
        void AsyncStorage.setItem(`${PLANT_PHOTOS_CACHE_PREFIX}${userId}`, JSON.stringify(updated));
        return updated;
      });

      setPlantDailyLogsMap((previous) => {
        const updated = { ...previous };
        Object.keys(updated).forEach((key) => {
          if (key.startsWith(`${plantId}_`) || updated[key].plantId === plantId) {
            delete updated[key];
          }
        });
        void AsyncStorage.setItem(plantDailyLogsCacheKey, JSON.stringify(updated));
        return updated;
      });

      return true;
    },
    [deletedPlantIds, deletedPlantIdsKey, deletePlantRecords, enqueueProfile, sessionCurrent, profiles, profilesCacheKey, activePlantId, userId, plantDailyLogsCacheKey]
  );

  // 3. Update plant profile details (name, variety, zone, thresholds, notes, etc.)
  const updatePlantProfile = useCallback(
    async (plantId: string, updates: Partial<PlantProfile>): Promise<boolean> => {
      const updatedProfiles = profiles.map((p) => {
        if (p.id === plantId) {
          return {
            ...p,
            ...updates,
            optimalThresholds: updates.optimalThresholds
              ? { ...p.optimalThresholds, ...updates.optimalThresholds }
              : p.optimalThresholds,
          };
        }
        return p;
      });

      const updatedProfile = updatedProfiles.find(profile => profile.id === plantId);
      if (!updatedProfile) return false;
      if (updatedProfile.thresholdPolicy) validateThresholdPolicy(updatedProfile.thresholdPolicy);
      await enqueueProfile({ id: plantId, profile: updatedProfile });
      await syncPlantTargets(updatedProfile);
      return true;
    },
    [profiles, enqueueProfile, syncPlantTargets]
  );

  // 4. Add a new plant profile (e.g. newly planted crop)
  const addNewPlantProfile = useCallback(
    async (newProfile: PlantProfile): Promise<boolean> => {
      if (deletedPlantIds[newProfile.id]) {
        const updatedDeleted = { ...deletedPlantIds };
        delete updatedDeleted[newProfile.id];
        setDeletedPlantIds(updatedDeleted);
        await AsyncStorage.setItem(deletedPlantIdsKey, JSON.stringify(updatedDeleted));
      }

      if (newProfile.thresholdPolicy) validateThresholdPolicy(newProfile.thresholdPolicy);
      await enqueueProfile({ id: newProfile.id, profile: newProfile, create: true });
      await syncPlantTargets(newProfile);
      return true;
    },
    [deletedPlantIds, deletedPlantIdsKey, enqueueProfile, syncPlantTargets]
  );

  // 5. Fetch / Restore historical logs from Firestore database
  const fetchLogsFromDatabase = useCallback(
    async (targetPlantId?: string) => {
      if (targetPlantId !== undefined && (typeof targetPlantId !== 'string' || !targetPlantId.trim())) {
        throw new TypeError('Choose a valid crop to restore its records.');
      }
      if (!db || !user?.id) {
        return { success: false, count: 0, message: 'Database offline or user not logged in.' };
      }

      setSyncing(true);
      try {
        let qLogs = query(collection(db, 'plant_daily_logs'), where('userId', '==', user.id));
        if (targetPlantId) {
          qLogs = query(
            collection(db, 'plant_daily_logs'),
            where('userId', '==', user.id),
            where('plantId', '==', targetPlantId)
          );
        }
        const snap = await getDocs(qLogs);
        const restoredMap: Record<string, PlantDailyLogRecord> = {};


        snap.forEach((docSnap) => {
          const data = docSnap.data();
          const recKey = docSnap.id;
          restoredMap[recKey] = {
            id: docSnap.id,
            plantId: data.plantId,
            cropName: data.cropName,
            variety: data.variety,
            dayNumber: data.dayNumber || 1,
            dateString: data.dateString,
            formattedDate: data.formattedDate,
            timestamp: data.timestamp || new Date().toISOString(),
            season: data.season || 'Winter',
            stage: data.stage || 'Vegetative',
            sensorSetId: data.sensorSetId,
              thresholdContext: data.thresholdContext,
            zone: data.zone,
            zoneId: data.zoneId,
            growingSystem: data.growingSystem,
            source: data.source || 'cloud',
            loggingStatus: data.loggingStatus || 'complete',
            isSimulated: Boolean(data.isSimulated),
            readings: data.readings,
            minReadings: data.minReadings,
            maxReadings: data.maxReadings,
            isOptimal: Boolean(data.isOptimal),
            photos: data.photos || [],
            notes: data.notes,
            isAutomatedDailyAvg: true,
            sampleCount: data.sampleCount || 1,
            sensorStatuses: data.sensorStatuses,
            missingMetrics: data.missingMetrics,
            isFirestoreSynced: true,
            lastFetchedAt: new Date().toISOString(),
          };
        });

        try {
          let qDaily = query(collection(db, 'daily_sensor_logs'), where('userId', '==', user.id));
          if (targetPlantId) {
            qDaily = query(
              collection(db, 'daily_sensor_logs'),
              where('userId', '==', user.id),
              where('plantId', '==', targetPlantId)
            );
          }
          const snapDaily = await getDocs(qDaily);
          snapDaily.forEach((docSnap) => {
            const data = docSnap.data();
            const pId = data.plantId || targetPlantId;
            const dStr = data.dateString || data.date;
            if (pId && dStr) {
              const compositeKey = `${pId}_${dStr}`;
              if (!restoredMap[compositeKey]) {
                restoredMap[compositeKey] = {
                  id: docSnap.id,
                  plantId: pId,
                  cropName: data.cropName || data.plantName,
                  variety: data.variety || '',
                  dayNumber: data.dayNumber || 1,
                  dateString: dStr,
                  formattedDate: data.formattedDate || dStr,
                  timestamp: data.timestamp || new Date().toISOString(),
                  season: data.season || 'Winter',
                  stage: data.stage || 'Vegetative',
                  sensorSetId: data.sensorSetId,
              thresholdContext: data.thresholdContext,
                  zone: data.zone,
                  zoneId: data.zoneId,
                  growingSystem: data.growingSystem,
                  source: data.source || 'cloud',
                  loggingStatus: data.loggingStatus || 'complete',
                  isSimulated: Boolean(data.isSimulated),
                  readings: data.readings,
                  minReadings: data.minReadings,
                  maxReadings: data.maxReadings,
                  isOptimal: Boolean(data.isOptimal),
                  photos: data.photos || [],
                  notes: data.notes,
                  isAutomatedDailyAvg: true,
                  sampleCount: data.sampleCount || 1,
                  sensorStatuses: data.sensorStatuses,
                  missingMetrics: data.missingMetrics,
                  isFirestoreSynced: true,
                  lastFetchedAt: new Date().toISOString(),
                };
              }
            }
          });
        } catch (e) {
          console.warn('[usePlantProfiles] daily_sensor_logs query warning:', e);
        }

        let qPlantLogs = query(collection(db, 'plant_logs'), where('userId', '==', user.id));
        if (targetPlantId) {
          qPlantLogs = query(
            collection(db, 'plant_logs'),
            where('userId', '==', user.id),
            where('plantId', '==', targetPlantId)
          );
        }
        const snapPlantLogs = await getDocs(qPlantLogs);
        const restoredPhotos: Record<string, PlantGrowthPhotoRecord[]> = { ...customPhotos };

        snapPlantLogs.forEach((docSnap) => {
          const data = docSnap.data();
          const pid = data.plantId;
          if (!pid) return;
          if (!restoredPhotos[pid]) restoredPhotos[pid] = [];
          const alreadyHas = restoredPhotos[pid].some(
            (p) => p.id === docSnap.id || (p.timestamp === data.timestamp && p.imageUrl === data.imageUrl)
          );
          if (!alreadyHas) {
            restoredPhotos[pid].push({
              id: docSnap.id,
              plantId: pid,
              plantName: data.plantName || pid,
              stage: data.stage || 'Vegetative',
              timestamp: logPhotoTimestamp(data.timestamp) || logPhotoTimestamp(data.createdAt) || new Date().toISOString(),
              dateString: data.dateString,
              imageUrl: data.imageUrl || '',
              notes: data.notes || '',
              readings: data.readings,
            });
          }
        });

        const mergedMap = { ...plantDailyLogsMap, ...restoredMap };
        if (!sessionCurrent()) throw new Error('The sign-in session changed.');
        setPlantDailyLogsMap(mergedMap);
        await AsyncStorage.setItem(plantDailyLogsCacheKey, JSON.stringify(mergedMap));

        setCustomPhotos(restoredPhotos);
        await AsyncStorage.setItem(`${PLANT_PHOTOS_CACHE_PREFIX}${userId}`, JSON.stringify(restoredPhotos));

        return {
          success: true,
          count: Object.keys(restoredMap).length + snapPlantLogs.size,
          message: `Restored ${Object.keys(restoredMap).length} daily sensor logs and ${snapPlantLogs.size} growth photos from Firestore.`,
        };
      } catch (err: any) {
        console.warn('[usePlantProfiles] fetchLogsFromDatabase error:', err);
        throw err;
      } finally {
        setSyncing(false);
      }
    },
    [user, plantDailyLogsMap, customPhotos, deletedDays, deletedDaysKey, plantDailyLogsCacheKey, userId, sessionCurrent]
  );

  const addGrowthPhotoToPlant = useCallback(
    async ({
      plantId,
      stage,
      imageUrl = '',
      imageBase64,
      notes = '',
      readings,
      timestamp,
      dateString,
    }: {
      plantId: string;
      stage: string;
      imageUrl?: string;
      imageBase64?: string;
      notes?: string;
      readings?: PlantLogReading;
      timestamp?: string;
      dateString?: string;
    }): Promise<PlantGrowthPhotoRecord> => {
      const targetPlant = profiles.find((p) => p.id === plantId);
      if (!targetPlant) throw new Error('Select a plant before saving the log.');
      if (!user?.id || auth.currentUser?.uid !== user.id) throw new Error('Sign in before saving a plant log.');
      const logRef = doc(collection(db, 'plant_logs'));
      const image = await stageLogPhoto(user.id, logRef.id, imageUrl, imageBase64);
      const recordedAt = new Date(timestamp || Date.now());
      const recordedDay = dateString || getFarmDateString(recordedAt, targetPlant.thresholdPolicy?.timeZone);

      const newPhoto: PlantGrowthPhotoRecord = {
        id: logRef.id,
        thresholdContext: getPlantTargets(targetPlant, recordedAt),
        plantId: targetPlant.id,
        plantName: `${targetPlant.name} (${targetPlant.zone})`,
        stage,
        timestamp: recordedAt.toISOString(),
        dateString: recordedDay,
        imageUrl: image.imageUrl,
        notes: notes.trim(),
        readings: {
          temperature: readings?.temperature ?? null,
          humidity: readings?.humidity ?? null,
          ph: readings?.ph ?? null,
          tds: readings?.tds ?? null,
          waterTemp: readings?.waterTemp ?? null,
          waterLevel: readings?.waterLevel ?? null,
          lightIntensity: readings?.lightIntensity ?? null,
          vpd: readings?.vpd ?? null,
        },
      };

      // Report success only after the permanent photo and log are acknowledged.
      if (!sessionCurrent()) throw new Error('The sign-in session changed.');
      const batch = writeBatch(db);
      image.write?.(batch);
      batch.set(logRef, { ...newPhoto, userId: user.id, userEmail: user.email || '', createdAt: serverTimestamp() });
      await batch.commit();
      if (!sessionCurrent()) throw new Error('The sign-in session changed.');

      const restored = { ...deletedDays };
      delete restored[targetPlant.id + '_all'];
      delete restored[targetPlant.id + '_' + recordedDay];
      setDeletedDays(restored);
      await AsyncStorage.setItem(deletedDaysKey, JSON.stringify(restored))
        .catch((error) => console.warn('Log saved in the cloud; local deletion markers could not be updated:', error));


      // Merge with the latest snapshot rather than replacing concurrently saved photos.
      setCustomPhotos((previous) => {
        const updated = { ...previous, [targetPlant.id]: [newPhoto, ...(previous[targetPlant.id] || []).filter((entry) => entry.id !== newPhoto.id)] };
        void AsyncStorage.setItem(PLANT_PHOTOS_CACHE_PREFIX + userId, JSON.stringify(updated))
          .catch((error) => console.warn('Photo is saved in the cloud; local cache could not be updated:', error));
        return updated;
      });

      return newPhoto;
    },
    [profiles, user, userId, deletedDays, deletedDaysKey, sessionCurrent]
  );

  const editGrowthPhoto = useCallback(async (id: string, change: { imageUrl?: string; imageBase64?: string; imageMimeType?: string; notes: string; stage: string }) => {
    if (!user?.id) throw new Error('Sign in before editing a log photo.');
    const updated = await updateLogPhoto(user.id, id, change) as PlantGrowthPhotoRecord;
    updated.timestamp = logPhotoTimestamp(updated.timestamp) || new Date().toISOString();
    if (auth.currentUser?.uid !== user.id) return;
    setCustomPhotos(previous => {
      const photos = { ...previous, [updated.plantId]: [updated, ...(previous[updated.plantId] || []).filter(photo => photo.id !== id)] };
      void AsyncStorage.setItem(PLANT_PHOTOS_CACHE_PREFIX + user.id, JSON.stringify(photos)).catch(error => console.warn('Could not cache edited photo:', error));
      return photos;
    });
  }, [user?.id]);

  // Sync plant profiles and recorded daily measurements to Firestore.
  const seedProfilesToDatabase = useCallback(async () => {
    if (!user?.id || auth.currentUser?.uid !== user.id) throw new Error('Sign in before syncing plant records.');
    setSyncing(true);
    try {
      const writes: { reference: ReturnType<typeof doc>; data: any }[] = [];
      const ownProfiles = profiles.filter((profile) => !deletedPlantIds[profile.id]);
      for (const profile of ownProfiles) {
        writes.push({ reference: doc(db, 'plant_profiles', user.id + '_' + profile.id), data: cleanFirestorePayload({
          ...profile, userId: user.id, userEmail: user.email || '', updatedAt: serverTimestamp(),
        }) });
        const records = buildRecordedPlantDailyLogs(profile, customPhotos[profile.id] || [], mergedDailyLogsMap, deletedDays);
        for (const record of records) writes.push({ reference: doc(db, 'plant_daily_logs', user.id + '_' + record.id), data: cleanFirestorePayload({
          ...record, userId: user.id, userEmail: user.email || '', updatedAt: serverTimestamp(),
        }) });
      }
      for (let offset = 0; offset < writes.length; offset += 400) {
        const batch = writeBatch(db);
        writes.slice(offset, offset + 400).forEach(({ reference, data }) => batch.set(reference, data, { merge: true }));
        await batch.commit();
      }
      await AsyncStorage.setItem(profilesCacheKey, JSON.stringify(ownProfiles));
      return { success: true, count: ownProfiles.length, records: writes.length - ownProfiles.length };
    } finally { setSyncing(false); }
  }, [user?.id, user?.email, profiles, customPhotos, mergedDailyLogsMap, deletedDays, deletedPlantIds, profilesCacheKey]);

  const saveTodayLog = useCallback(async () => {
    const record = await dailyLogger.syncTodayToFirestore();
    if (!sessionCurrent()) throw new Error('The sign-in session changed.');
    const updated = { ...deletedDays };
    if (updated[record.plantId + '_all']) {
      for (const previous of Object.values(mergedDailyLogsMap)) {
        if (previous.plantId === record.plantId && previous.dateString !== record.dateString) {
          updated[record.plantId + '_' + previous.dateString] = true;
        }
      }
    }
    delete updated[record.plantId + '_all'];
    delete updated[record.plantId + '_' + record.dateString];
    await AsyncStorage.setItem(deletedDaysKey, JSON.stringify(updated));
    setDeletedDays(updated);
    return record;
  }, [dailyLogger.syncTodayToFirestore, deletedDays, deletedDaysKey, mergedDailyLogsMap, sessionCurrent]);

  return {
    dailyLogger: { ...dailyLogger, syncTodayToFirestore: saveTodayLog },
    sensorPlant,
    sensorSets,
    profiles,
    activePlantId,
    activeProfile,
    setActivePlantId,
    activePlantAnnualReadings,
    activePlantDailyLogs,
    activePlantGrowthPhotos,
    activePlantStats,
    addGrowthPhotoToPlant,
    editGrowthPhoto,
    assignSensorSetToPlant,
    deleteDailyLog,
    deleteEntirePlantHistory,
    deletePlantProfileEntirely,
    updatePlantProfile,
    addNewPlantProfile,
    fetchLogsFromDatabase,
    seedProfilesToDatabase,
    loading,
    syncing,
  };
}
