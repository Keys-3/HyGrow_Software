import { collection, doc, runTransaction } from 'firebase/firestore';
import { auth, db } from '../../firebase';
import { stageLogPhoto } from './plantLogPhotos';
export async function updateLogPhoto(userId: string, id: string, change: { imageUrl?: string; imageBase64?: string; imageMimeType?: string; notes: string; stage: string }) {
  if (auth.currentUser?.uid !== userId) throw new Error('Sign in before editing a log photo.');
  const reference = doc(db, 'plant_logs', id);
  const replacement = change.imageUrl
    ? await stageLogPhoto(userId, doc(collection(db, 'plant_logs')).id, change.imageUrl, change.imageBase64)
    : undefined;
  return runTransaction(db, async transaction => {
    const snapshot = await transaction.get(reference);
    if (!snapshot.exists()) throw new Error('This photo record is no longer available.');
    const original = snapshot.data();
    if (original.userId !== userId) throw new Error('You can edit only your own log photos.');
    if (auth.currentUser?.uid !== userId) throw new Error('Your session changed. Please sign in again.');
    replacement?.write?.(transaction);
    const patch = { imageUrl: replacement?.imageUrl ?? original.imageUrl ?? '', notes: change.notes.trim(), stage: change.stage };
    transaction.update(reference, patch);
    return { ...original, ...patch, id };
  });
}
