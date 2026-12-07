import { CROP_PHOTO_PREFIX, logPhotoMimeType, parseCropPhotoUri } from '../utils/logPhotoData';
import { readPhotoBase64 } from './logPhotoFiles';
import { fetchDeviceCyclePhoto } from './ownedDevices';
import type { AccountWorkspace } from '../components/AccountWorkspace';
import { getCoolifySessionUid } from './coolifyAccount';

export async function resolveLogPhoto(uri: string, workspace?: AccountWorkspace): Promise<string> {
  if (uri.startsWith(CROP_PHOTO_PREFIX)) {
    const { uid, deviceId, cycleId, observationId } = parseCropPhotoUri(uri);
    const actor = workspace?.actorId ?? uid;
    if ((workspace && workspace.account.id !== uid) || getCoolifySessionUid() !== actor) throw new Error('Sign in to view this private crop photo.');
    const photo = await fetchDeviceCyclePhoto(deviceId, cycleId, observationId, workspace);
    const mimeType = logPhotoMimeType(photo.imageBase64);
    if (getCoolifySessionUid() !== actor || !mimeType || mimeType !== photo.mimeType) throw new Error('This crop photo is unavailable.');
    return 'data:' + mimeType + ';base64,' + photo.imageBase64;
  }
  return uri;
}

/** Export the saved bytes, not an expiring picker URL or a device-only file path. */
export async function exportLogPhotoDataUri(uri: string, workspace?: AccountWorkspace) {
  const source = await resolveLogPhoto(uri, workspace);
  const base64 = source.startsWith('data:image/') ? source.slice(source.indexOf(',') + 1) : await readPhotoBase64(source);
  const mimeType = logPhotoMimeType(base64);
  if (!mimeType) throw new Error('A photo could not be exported. Please select a JPEG, PNG or WebP image.');
  return 'data:' + mimeType + ';base64,' + base64;
}
