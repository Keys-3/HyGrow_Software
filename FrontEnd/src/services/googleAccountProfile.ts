import type { Auth, User } from 'firebase/auth';
import { doc, runTransaction, serverTimestamp, type Firestore } from 'firebase/firestore';
import { getBackendUrl } from '../utils/apiConfig';
import { requireBackendUrl } from '../utils/securityPolicy';

export type GoogleSignupRole = 'farmer' | 'customer';
export const UNLINKED_GOOGLE = 'hygrow/google-unlinked';

export function googleAccountEmail(user: User) {
  return user.email || user.providerData.find(provider => provider.providerId === 'google.com')?.email?.trim().toLowerCase() || null;
}

export async function ensureGoogleProfile(auth: Auth, db: Firestore, user: User, createRole?: GoogleSignupRole) {
  const email = user.email;
  const ref = doc(db, 'users', user.uid);
  const checkSession = () => {
    if (auth.currentUser?.uid !== user.uid) {
      throw Object.assign(new Error('Your session changed. Try again.'), { code: 'hygrow/google-session-changed' });
    }
  };
  const needsProviderEmail = await runTransaction(db, async transaction => {
    checkSession();
    if ((await transaction.get(ref)).exists()) return false;
    if (!createRole) throw Object.assign(new Error('Google is not linked.'), { code: UNLINKED_GOOGLE });
    if (!email) return true;
    checkSession();
    transaction.set(ref, {
      uid: user.uid,
      email,
      role: createRole,
      name: (user.displayName?.trim() || email.split('@')[0] || 'HyGrow member').slice(0, 100),
      createdAt: serverTimestamp(),
    });
    return false;
  });
  if (!needsProviderEmail) return;

  const origin = requireBackendUrl(getBackendUrl(), __DEV__).replace(/\/$/, '');
  const token = await user.getIdToken();
  checkSession();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  let response: Response;
  try {
    response = await fetch(origin + '/api/account/google-profile', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: createRole }),
      cache: 'no-store',
      redirect: 'error',
      signal: controller.signal,
    });
  } catch {
    throw Object.assign(new Error('Could not reach HyGrow.'), { code: 'auth/network-request-failed' });
  } finally {
    clearTimeout(timeout);
  }
  checkSession();
  if (response.ok) return;
  const code = response.status === 409 ? 'auth/account-exists-with-different-credential'
    : response.status === 422 ? 'hygrow/google-email-required'
    : 'hygrow/google-profile-unavailable';
  throw Object.assign(new Error('Could not create the HyGrow profile.'), { code });
}
