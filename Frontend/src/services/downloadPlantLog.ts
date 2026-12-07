import { buildPlantLogCsv } from '../utils/plantLogCsv';
import { buildPlantLogExport, buildPlantLogJson, selectPlantLogRange } from '../utils/plantLogExport';
import { CROP_PHOTO_PREFIX, isStoredLogPhoto } from '../utils/logPhotoData';
import type { AccountWorkspace } from '../components/AccountWorkspace';
import { captureAuthSession } from './authHeaders';
import { downloadLogArchive, downloadLogCsv, downloadLogJson } from './logCsvDownload';
import { exportLogPhotoDataUri } from './plantLogPhotos';

export type PlantLogExportSelection = { format: 'csv' | 'json' | 'zip'; from: string; to: string };

export async function downloadPlantLog(uid: string, crop: { id: string; name: string; plantingDate?: string; timeZone?: string },
  records: any[], sensorKeys: readonly string[], selection: PlantLogExportSelection, workspace?: AccountWorkspace) {
  const currentSession = captureAuthSession(workspace?.actorId ?? uid);
  if ((workspace && workspace.account.id !== uid) || !currentSession()) throw new Error('Sign in again to export these records.');
  const { format, from, to } = selection;
  const days = selectPlantLogRange(records, from, to);
  if (!days.length) throw new Error('There are no saved records in this date range.');

  const name = crop.name.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'plant_logs';
  const filename = `${name}_${from}${from === to ? '' : '_to_' + to}`;
  if (format === 'csv') return downloadLogCsv(filename + '.csv', buildPlantLogCsv(crop, days, {}, sensorKeys, false));
  if (format === 'json') return downloadLogJson(filename + '.json', buildPlantLogJson(crop, days, sensorKeys));

  const photoData: Record<string, string> = {};
  const expired = new Set<string>();
  for (const day of days) for (const photo of day.photos ?? []) {
    const reference = photo.imageUrl;
    if (!isStoredLogPhoto(reference) || photoData[reference] || expired.has(reference)) continue;
    try { photoData[reference] = await exportLogPhotoDataUri(reference, workspace); }
    catch (error) {
      if (!reference.startsWith(CROP_PHOTO_PREFIX) || (error as { status?: number })?.status !== 404) throw error;
      expired.add(reference);
    }
  }
  if (!currentSession()) throw new Error('Your session changed. Sign in again to export these records.');
  const included = expired.size ? days.map(day => ({ ...day, photos: day.photos?.filter((photo: any) => !expired.has(photo.imageUrl)) })) : days;
  const { archive } = buildPlantLogExport(crop, included, photoData, sensorKeys);
  return downloadLogArchive(filename + '.zip', archive);
}
