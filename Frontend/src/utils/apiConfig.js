import { Platform } from 'react-native';
import Constants from 'expo-constants';

export const PRODUCTION_BACKEND_URL = 'https://hygrow.onrender.com';
export const COOLIFY_BACKEND_URL = 'https://hygrow-india.duckdns.org';
const defaultBackendUrl = process.env.EXPO_PUBLIC_HYGROW_DATA_BACKEND === 'firebase'
  ? PRODUCTION_BACKEND_URL : COOLIFY_BACKEND_URL;

export const getBackendUrl = () => {
  if (__DEV__ && Platform.OS === 'web' && process.env.EXPO_PUBLIC_HYGROW_DATA_BACKEND !== 'firebase' &&
      typeof window !== 'undefined') return window.location.origin;

  // 1. Explicit backend URL via environment variable
  const envUrl = process.env.EXPO_PUBLIC_BACKEND_URL;
  if (envUrl && typeof envUrl === 'string' && envUrl.trim().length > 0) {
    const trimmed = envUrl.trim();
    // On physical mobile device or standalone APK, do not use localhost/10.0.2.2/internal IP
    if (Platform.OS !== 'web' && (trimmed.includes('localhost') || trimmed.includes('10.0.2.2') || trimmed.includes('127.0.0.1'))) {
      return defaultBackendUrl;
    }
    return trimmed;
  }

  // 2. Production or Standalone APK/iOS builds ALWAYS use live production backend
  if (!__DEV__ || (Platform.OS !== 'web' && !Constants?.expoConfig?.hostUri)) {
    return defaultBackendUrl;
  }

  // 3. Local development with active Expo Go / dev client connected to Metro host
  const hostUri = Constants?.expoConfig?.hostUri;
  if (hostUri && typeof hostUri === 'string') {
    const ip = hostUri.split(':')[0];
    if (ip && ip !== 'localhost' && ip !== '127.0.0.1') {
      return `http://${ip}:3000`;
    }
  }

  // 4. Local web development
  if (Platform.OS === 'web') {
    return 'http://localhost:3000';
  }

  // 5. Default safe fallback is ALWAYS the live production backend
  return defaultBackendUrl;
};

export const BACKEND_URL = getBackendUrl();

/** Explicit contact-service override for testing the local backend independently. */
export const getContactBackendUrl = () => {
  const override = process.env.EXPO_PUBLIC_CONTACT_BACKEND_URL?.trim();
  if (__DEV__ && Platform.OS === 'web' && process.env.EXPO_PUBLIC_HYGROW_DATA_BACKEND !== 'firebase') {
    return getBackendUrl();
  }
  // A dedicated HTTPS contact service is valid on every platform.
  if (override) {
    try { const url = new URL(override); if (url.protocol === 'https:' && !url.username && !url.password && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return override.replace(/\/$/, ''); } catch {}
  }
  // Local HTTP overrides are only for browser development.
  if (__DEV__ && Platform.OS === 'web') {
    if (override) return override.replace(/\/$/, '');
    // Metro started before .env changes may not expose the new variable.
    // Local browser development must use the local contact service in that case.
    const hostname = typeof window !== 'undefined' ? window.location.hostname : '';
    if (hostname === 'localhost' || hostname === '127.0.0.1') return 'http://' + hostname + ':3000';
  }
  return getBackendUrl();
};
