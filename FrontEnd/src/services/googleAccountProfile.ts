import type { Auth, User } from 'firebase/auth';
import { doc, runTransaction, serverTimestamp, type Firestore } from 'firebase/firestore';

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
  await runTransaction(db, async transaction => {
    checkSession();
    const profile = await transaction.get(ref);
    checkSession();
    if (profile.exists()) {
      if (email && profile.get('email') === '') transaction.update(ref, { email });
      return;
    }
    if (!createRole) throw Object.assign(new Error('Google is not linked.'), { code: UNLINKED_GOOGLE });
    transaction.set(ref, {
      uid: user.uid,
      // Only store Firebase's primary email as the account contact. Google
      // accounts can have a verified provider identity without a primary email.
      email: email || '',
      role: createRole,
      name: (user.displayName?.trim() || googleAccountEmail(user)?.split('@')[0] || 'HyGrow member').slice(0, 100),
      createdAt: serverTimestamp(),
    });
  });
  checkSession();
}
