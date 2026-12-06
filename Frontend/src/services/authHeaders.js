import { getCoolifySessionUid, getCoolifyToken } from './coolifyAccount';
import { coolifyAccountUrl, fetchCoolifyAccount } from './coolifyAccountPlatform';

export function captureAuthSession(uid) {
  const token = getCoolifyToken();
  const matches = Boolean(uid && token && getCoolifySessionUid() === uid);
  return () => matches && getCoolifySessionUid() === uid && getCoolifyToken() === token;
}

export async function fetchWithAuth(path, options = {}) {
  if (typeof path !== 'string' || !/^\/(?!\/)[^\\\s]*$/u.test(path)) {
    throw new Error('Use a relative API path.');
  }
  const headers = new Headers(options.headers);

  const url = coolifyAccountUrl(path);
  const token = getCoolifyToken();
  if (!token) throw new Error('Please sign in to continue.');
  headers.set('Authorization', `Bearer ${token}`);
  return fetchCoolifyAccount(url, { ...options, headers });
}

