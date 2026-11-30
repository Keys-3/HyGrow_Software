import AsyncStorage from '@react-native-async-storage/async-storage';
import { collection, doc, getDocsFromServer, query, serverTimestamp, where, writeBatch } from 'firebase/firestore';
import { auth, db } from '../../firebase';
import { getFarmDateString } from '../utils/plantThresholds';
import { logPhotoMimeType, splitLogPhoto } from '../utils/logPhotoData';
import { cacheLogPhoto, readPhotoBase64, removeCachedLogPhoto } from './logPhotoFiles';
import { stageLogPhoto } from './plantLogPhotos';
import type { DeviceCycle } from './ownedDevices';

type Draft = {
  id: string;
  scope: Pick<DeviceCycle, 'id' | 'deviceId' | 'ownershipEpoch'>;
  dateString: string;
  timestamp: string;
  notes: string;
  stage: string;
  localPhoto: string;
};

const prefix = (uid: string) => 'hygrow-cycle-draft:' + uid + ':';
const photoKey = (uid: string, id: string) => 'draft_' + uid + '_' + id;
const listeners = new Set<() => void>();
const running = new Map<string, Promise<void>>();

function updated() {
  listeners.forEach(listener => listener());
}
export function onCycleDraftsUpdated(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export async function listCycleDrafts(uid: string, cycleId?: string): Promise<Draft[]> {
  if (!uid || auth.currentUser?.uid !== uid) return [];
  const keys = (await AsyncStorage.getAllKeys()).filter(key => key.startsWith(prefix(uid)));
  if (!keys.length) return [];
  const entries = await AsyncStorage.multiGet(keys);
  return entries.flatMap(([, value]) => {
    try {
      const item: Draft = value ? JSON.parse(value) : null;
      return item && (!cycleId || item.scope.id === cycleId) ? [item] : [];
    } catch { return []; }
  });
}

export async function queueCycleObservation(uid: string, cycle: DeviceCycle, input: {
  notes: string; stage: string; photo?: { uri: string; base64?: string | null };
}) {
  if (!uid || auth.currentUser?.uid !== uid) throw new Error('Sign in to save a crop log.');
  const existing = await listCycleDrafts(uid);
  if (existing.length >= 10) throw new Error('Sync existing drafts before adding another.');
  const id = doc(collection(db, 'plant_logs')).id;
  const now = new Date();
  let localPhoto = '';
  if (input.photo) {
    const base64 = input.photo.base64 || await readPhotoBase64(input.photo.uri);
    const segments = splitLogPhoto(base64);
    const mimeType = logPhotoMimeType(segments[0]);
    if (!mimeType) throw new Error('Choose a JPEG, PNG or WebP photo.');
    localPhoto = await cacheLogPhoto(photoKey(uid, id), segments.join(''), mimeType);
  }
  const draft: Draft = {
    id, scope: { id: cycle.id, deviceId: cycle.deviceId, ownershipEpoch: cycle.ownershipEpoch },
    dateString: getFarmDateString(now, cycle.timeZone), timestamp: now.toISOString(),
    notes: input.notes.trim(), stage: input.stage, localPhoto,
  };
  try {
    if (auth.currentUser?.uid !== uid) throw new Error('Your sign-in session changed.');
    await AsyncStorage.setItem(prefix(uid) + id, JSON.stringify(draft));
  } catch (error) {
    await removeCachedLogPhoto(photoKey(uid, id)).catch(() => {});
    throw error;
  }
  updated();
  void flushCycleDrafts(uid).catch(() => {});
}

export function flushCycleDrafts(uid: string): Promise<void> {
  const earlier = running.get(uid);
  if (earlier) return earlier;
  const operation = (async () => {
    for (const draft of await listCycleDrafts(uid)) {
      if (auth.currentUser?.uid !== uid) return;
      const path = doc(db, 'plant_logs', draft.id);
      const saved = await getDocsFromServer(query(collection(db, 'plant_logs'),
        where('userId', '==', uid), where('id', '==', draft.id)));
      if (saved.empty) {
        const photo = await stageLogPhoto(uid, draft.id, draft.localPhoto);
        if (auth.currentUser?.uid !== uid) return;
        const batch = writeBatch(db);
        photo.write?.(batch);
        batch.set(path, {
          id: draft.id, userId: uid,
          plantId: draft.scope.id, cycleId: draft.scope.id,
          deviceId: draft.scope.deviceId, ownershipEpoch: draft.scope.ownershipEpoch,
          timestamp: draft.timestamp, dateString: draft.dateString, notes: draft.notes, stage: draft.stage,
          imageUrl: photo.imageUrl, readings: {}, createdAt: serverTimestamp(),
        });
        await batch.commit();
      }
      await AsyncStorage.removeItem(prefix(uid) + draft.id);
      await removeCachedLogPhoto(photoKey(uid, draft.id)).catch(() => {});
      updated();
    }
  })().finally(() => { running.delete(uid); });
  running.set(uid, operation);
  return operation;
}
