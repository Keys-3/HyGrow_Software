import { auth } from '../../firebase';
import type { GoogleSignupRole } from './googleAccountProfile';

export const googleConfigured = typeof window !== 'undefined';
export const GOOGLE_ACCOUNT_UPDATED = 'hygrow:google-account-updated';
export const GOOGLE_TAB_LIFETIME = 10 * 60 * 1000;
export const googleTabKey = (id: string) => `hygrow:google-tab:${id}`;

export type GoogleTabRequest =
  | { action: 'sign-in'; createRole?: GoogleSignupRole; uid: null; createdAt: number }
  | { action: 'link' | 'set-password'; uid: string; createdAt: number };

export function openGoogleTab(action: GoogleTabRequest['action'], createRole?: GoogleSignupRole) {
  const uid = auth.currentUser?.uid ?? null;
  if (action === 'sign-in' ? uid : !uid) {
    throw Object.assign(new Error('Your sign-in session changed.'), { code: 'hygrow/google-session-changed' });
  }
  const id = crypto.randomUUID();
  const key = googleTabKey(id);
  const createdAt = Date.now();
  const request: GoogleTabRequest = action === 'sign-in'
    ? { action, uid: null, createRole, createdAt }
    : { action, uid: uid!, createdAt };

  localStorage.setItem(key, JSON.stringify(request));
  // Open from the click and drop the opener before loading external content.
  const tab = window.open('about:blank', '_blank');
  if (!tab) {
    localStorage.removeItem(key);
    throw Object.assign(new Error('Unable to open the Google tab.'), { code: 'hygrow/google-tab-blocked' });
  }
  tab.opener = null;
  tab.location.replace(`/google-account?request=${id}`);
  window.setTimeout(() => localStorage.removeItem(key), GOOGLE_TAB_LIFETIME);
}

export function onGoogleAccountUpdated(listener: () => void) {
  function handleUpdate(event: StorageEvent) {
    if (event.key === GOOGLE_ACCOUNT_UPDATED && event.newValue === auth.currentUser?.uid) listener();
  }
  window.addEventListener('storage', handleUpdate);
  return () => window.removeEventListener('storage', handleUpdate);
}

// The mobile app resolves these operations from googleProvider.native.ts.
function nativeOnly(): never {
  throw new Error('Open the Google account tab to continue.');
}
export const signInWithGoogle = nativeOnly as typeof import('./googleProvider.native').signInWithGoogle;
export const linkGoogle = nativeOnly as typeof import('./googleProvider.native').linkGoogle;
export const reauthenticateGoogle = nativeOnly as typeof import('./googleProvider.native').reauthenticateGoogle;
