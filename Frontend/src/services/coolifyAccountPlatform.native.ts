import { fetch as nativeFetch } from 'expo/fetch';
import { getBackendUrl, PRODUCTION_BACKEND_URL } from '../utils/apiConfig';
import { requireBackendUrl } from '../utils/securityPolicy';
import type { CoolifyAccountRequest } from './coolifyAccountPlatform';

export const supportsCoolifyOfflineRestore = true;

function backendOrigin() {
  const configured = requireBackendUrl(process.env.EXPO_PUBLIC_BACKEND_URL?.trim());
  const url = new URL(requireBackendUrl(getBackendUrl()));
  if (url.origin !== new URL(configured).origin || url.origin === PRODUCTION_BACKEND_URL ||
    url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Configure the HTTPS origin of the Coolify deployment for this app.');
  }
  return url.origin;
}

export function coolifyAccountUrl(path: string) { return `${backendOrigin()}${path}`; }

export function fetchCoolifyAccount(url: string, request: CoolifyAccountRequest) {
  return nativeFetch(url, { ...request, credentials: 'omit', redirect: 'error' });
}

async function secureStore() {
  // Legacy builds can load this module without initializing the SecureStore native module.
  try {
    return await import('expo-secure-store');
  } catch {
    throw new Error('Install a HyGrow build with secure account storage.');
  }
}

function sessionKey() {
  const origin = backendOrigin();
  const hostKey = Array.from(new URL(origin).host, character => character.charCodeAt(0).toString(16).padStart(2, '0')).join('');
  return `hygrow.coolify-account-session.${hostKey}`;
}

export async function readCoolifySession() {
  const key = sessionKey();
  const store = await secureStore();
  try {
    return await store.getItemAsync(key);
  } catch {
    throw new Error('Could not read your saved session. Unlock this device and try again.');
  }
}

export async function writeCoolifySession(value: string | null) {
  const key = sessionKey();
  const store = await secureStore();
  try {
    if (value === null) await store.deleteItemAsync(key);
    else await store.setItemAsync(key, value, { keychainAccessible: store.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  } catch {
    throw new Error('Could not update your saved session. Unlock this device and try again.');
  }
}
