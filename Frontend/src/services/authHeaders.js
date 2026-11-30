import { getBackendUrl } from '../utils/apiConfig';
import { requireBackendUrl } from '../utils/securityPolicy';
import { auth } from '../../firebase';
import { getCoolifySessionUid, getCoolifyToken, usesCoolifyAccounts } from './coolifyAccount';
import { coolifyAccountUrl, fetchCoolifyAccount } from './coolifyAccountPlatform';

export function captureAuthSession(uid) {
  if (usesCoolifyAccounts) {
    const token = getCoolifyToken();
    const matches = Boolean(uid && token && getCoolifySessionUid() === uid);
    return () => matches && getCoolifySessionUid() === uid && getCoolifyToken() === token;
  }
  const user = auth.currentUser;
  return () => Boolean(uid && user?.uid === uid && auth.currentUser === user);
}

/**
 * Resolve a fresh Firebase token for each request; never persist bearer tokens.
 * @param {boolean} forceRefresh - whether to force exchange refresh token with Firebase Auth
 */
export async function getAuthHeaders(forceRefresh = false) {
  requireBackendUrl(getBackendUrl(), typeof __DEV__ !== 'undefined' && __DEV__);
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in to continue.');
  const token = await user.getIdToken(forceRefresh);
  if (auth.currentUser !== user) throw new Error('Your session changed. Please retry.');
  return { Authorization: `Bearer ${token}` };
}

export async function fetchWithAuth(path, options = {}) {
  if (typeof path !== 'string' || !/^\/(?!\/)[^\\\s]*$/u.test(path)) {
    throw new Error('Use a relative API path.');
  }
  const headers = new Headers(options.headers);

  if (usesCoolifyAccounts) {
    const url = coolifyAccountUrl(path);
    const token = getCoolifyToken();
    if (!token) throw new Error('Please sign in to continue.');
    headers.set('Authorization', `Bearer ${token}`);
    return fetchCoolifyAccount(url, { ...options, headers });
  }

  const origin = requireBackendUrl(getBackendUrl(), typeof __DEV__ !== 'undefined' && __DEV__).replace(/\/$/, '');
  const url = `${origin}${path}`;
  const current = auth.currentUser;
  const send = async (refresh) => {
    if (auth.currentUser !== current) throw new Error('Your session changed. Please retry.');
    const authHeaders = await getAuthHeaders(refresh);
    if (auth.currentUser !== current) throw new Error('Your session changed. Please retry.');
    const requestHeaders = new Headers(headers);
    requestHeaders.set('Authorization', authHeaders.Authorization);
    return fetch(url, { ...options, headers: requestHeaders });
  };

  const response = await send(false);

  if (response.status === 401) {
    try {
      return await send(true);
    } catch (_) {
      // Return original response if refresh attempt fails
    }
  }

  return response;
}

