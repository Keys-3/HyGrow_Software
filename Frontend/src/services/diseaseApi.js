import { fetchWithAuth } from './authHeaders';
import { Platform } from 'react-native';

async function readImage(asset, signal) {
  if (asset.base64) return asset.base64;
  const uri = asset.uri;
  if (!uri) return '';
  if (uri.startsWith('data:')) return uri.split(',')[1] || '';
  if (Platform.OS === 'web') {
    const response = await fetch(uri, { signal });
    if (!response.ok) return '';
    const blob = await response.blob();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result.split(',')[1] : '');
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }
  const files = await import('expo-file-system/legacy');
  return files.readAsStringAsync(uri, { encoding: files.EncodingType.Base64 });
}

export async function uploadDiseaseImage(asset, isCurrent = () => true) {
  const controller = new AbortController();
  let imageBase64;
  let readTimeout;
  try {
    if (asset) imageBase64 = await Promise.race([
      readImage(asset, controller.signal),
      new Promise((_, reject) => { readTimeout = setTimeout(() => { controller.abort(); reject(new Error('Photo load timed out.')); }, 4_000); }),
    ]);
  } catch {
    return { success: false, message: 'This photo could not be opened. Choose another photo.' };
  } finally { clearTimeout(readTimeout); }
  if (!imageBase64) return { success: false, message: 'Choose or take a leaf photo first.' };
  if (!isCurrent()) return { success: false, message: 'Your sign-in session changed.' };

  const timeout = setTimeout(() => controller.abort(), 18_000);
  try {
    const response = await fetchWithAuth('/api/disease-detect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        imageBase64,
        fileName: asset.fileName || 'leaf.jpg',
        mimeType: asset.mimeType || 'image/jpeg',
      }),
    });
    if (response.ok) {
      const result = await response.json();
      if (result?.success && result.result?.disease) return result;
    }
    if (response.status === 503) {
      const body = await response.json().catch(() => null);
      return { success: false, message: body?.message || 'The disease model is temporarily unavailable. Try again shortly.' };
    }
    if (response.status === 413) return { success: false, message: 'Choose a smaller photo and try again.' };
    if (response.status === 401) return { success: false, message: 'Sign in again to analyze a photo.' };
  } catch {
    // An inference error never produces a diagnosis.
  } finally {
    clearTimeout(timeout);
  }
  return { success: false, message: 'Disease analysis is unavailable. Try again in a moment.' };
}
