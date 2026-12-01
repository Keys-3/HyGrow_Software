import { collection, doc, getDoc, getDocs, getDocsFromServer, serverTimestamp, writeBatch, type DocumentData, type DocumentReference, type WriteBatch } from 'firebase/firestore';
import { auth, db } from '../../firebase';
import { CROP_PHOTO_PREFIX, LOG_PHOTO_PREFIX, logPhotoMimeType, parseCropPhotoUri, parseLogPhotoUri, splitLogPhoto } from '../utils/logPhotoData';
import { readPhotoBase64, cacheLogPhoto, removeCachedLogPhoto, readCachedLogPhoto } from './logPhotoFiles';
import { fetchDeviceCyclePhoto } from './ownedDevices';
import { getCoolifySessionUid } from './coolifyAccount';

export async function stageLogPhoto(userId: string, imageId: string, uri: string, base64?: string) {
  if (!uri) return { imageUrl: '', write: undefined };
  if (auth.currentUser?.uid !== userId) throw new Error('Sign in before saving a log photo.');
  const existing = parseLogPhotoUri(uri);
  if (existing && existing.userId !== userId) throw new Error('You can attach only your own saved photos.');
  if (existing || /^https:\/\//i.test(uri)) return { imageUrl: uri, write: undefined };

  const chunks = splitLogPhoto(base64 || await readPhotoBase64(uri));
  // Expo can return the source MIME type with separately converted image bytes.
  const mimeType = logPhotoMimeType(chunks[0]);
  if (!mimeType) throw new Error('Choose a JPEG, PNG or WebP photo.');
  const image = doc(db, 'plant_log_photos', userId, 'images', imageId);
  return {
    imageUrl: LOG_PHOTO_PREFIX + userId + '/' + imageId,
    write(batch: { set(reference: DocumentReference, data: DocumentData): unknown }) {
      batch.set(image, { userId, mimeType, chunkCount: chunks.length, createdAt: serverTimestamp() });
      chunks.forEach((data, index) => batch.set(doc(collection(image, 'chunks'), String(index)), { index, data }));
    },
  };
}

export async function persistLogPhoto(userId: string, imageId: string, uri: string, base64?: string) {
  const photo = await stageLogPhoto(userId, imageId, uri, base64);
  if (!photo.write) return photo.imageUrl;
  const image = doc(db, 'plant_log_photos', userId, 'images', imageId);
  if ((await getDoc(image)).exists()) return photo.imageUrl;
  const batch = writeBatch(db);
  photo.write(batch);
  await batch.commit();
  return photo.imageUrl;
}
const loading = new Map<string, Promise<string>>();
const resolved = new Map<string, string>();
export async function resolveLogPhoto(uri: string): Promise<string> {
  if (uri.startsWith(CROP_PHOTO_PREFIX)) {
    const { uid, deviceId, cycleId, observationId } = parseCropPhotoUri(uri);
    if (getCoolifySessionUid() !== uid) throw new Error('Sign in to view this private crop photo.');
    const photo = await fetchDeviceCyclePhoto(deviceId, cycleId, observationId);
    const mimeType = logPhotoMimeType(photo.imageBase64);
    if (getCoolifySessionUid() !== uid || !mimeType || mimeType !== photo.mimeType) throw new Error('This crop photo is unavailable.');
    return 'data:' + mimeType + ';base64,' + photo.imageBase64;
  }
  const key = parseLogPhotoUri(uri);
  if (!key) return uri;
  if (auth.currentUser?.uid !== key.userId) throw new Error('Sign in to view this private log photo.');
  if (resolved.has(uri)) return resolved.get(uri)!;
  if (loading.has(uri)) return loading.get(uri)!;
  const request = (async () => {
    const cached = await readCachedLogPhoto(key.userId + '_' + key.imageId);
    if (cached) return cached;
    const image = doc(db, 'plant_log_photos', key.userId, 'images', key.imageId);
    const metadata = await getDoc(image);
    if (!metadata.exists()) throw new Error('This photo has been removed.');
    const { mimeType, chunkCount } = metadata.data();
    const snapshot = await getDocs(collection(image, 'chunks'));
    const chunks = snapshot.docs.map((entry) => entry.data()).sort((a, b) => a.index - b.index);
    if (!chunks.length || chunks.length !== chunkCount || chunks.some((chunk, index) => chunk.index !== index)) throw new Error('The photo could not be fully loaded. Retry when connected.');
    const result = await cacheLogPhoto(key.userId + '_' + key.imageId, chunks.map((chunk) => chunk.data).join(''), logPhotoMimeType(chunks[0].data) ?? mimeType);
    resolved.set(uri, result);
    if (resolved.size > 12) resolved.delete(resolved.keys().next().value!);
    return result;
  })();
  loading.set(uri, request);
  try { return await request; } finally { loading.delete(uri); }
}
export async function stageLogPhotoDeletion(uri: string) {
  const key = parseLogPhotoUri(uri);
  if (!key || auth.currentUser?.uid !== key.userId) return null;
  const image = doc(db, 'plant_log_photos', key.userId, 'images', key.imageId);
  const chunks = await getDocsFromServer(collection(image, 'chunks'));
  return {
    write(batch: WriteBatch) {
      chunks.docs.forEach((chunk) => batch.delete(chunk.ref));
      batch.delete(image);
    },
    async clearCache() {
      resolved.delete(uri);
      await removeCachedLogPhoto(key.userId + '_' + key.imageId);
    },
  };
}

/** Export the saved bytes, not an expiring picker URL or a device-only file path. */
export async function exportLogPhotoDataUri(uri: string) {
  const source = await resolveLogPhoto(uri);
  const base64 = source.startsWith('data:image/') ? source.slice(source.indexOf(',') + 1) : await readPhotoBase64(source);
  const mimeType = logPhotoMimeType(base64);
  if (!mimeType) throw new Error('A photo could not be exported. Please select a JPEG, PNG or WebP image.');
  return 'data:' + mimeType + ';base64,' + base64;
}
