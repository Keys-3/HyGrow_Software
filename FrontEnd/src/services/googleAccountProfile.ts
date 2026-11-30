import type { Auth, User } from 'firebase/auth';
import { doc, runTransaction, serverTimestamp, type Firestore } from 'firebase/firestore';

export type GoogleSignupRole = 'farmer' | 'customer';
export const UNLINKED_GOOGLE = 'hygrow/google-unlinked';

export async function ensureGoogleProfile(auth: Auth, db: Firestore, user: User, createRole?: GoogleSignupRole) {
  const email = user.email;
  if (!email) throw new Error('The Google account needs an email address.');
  const ref = doc(db, 'users', user.uid);
  const checkSession = () => {
    if (auth.currentUser?.uid !== user.uid) throw new Error('Your session changed. Try again.');
  };
  await runTransaction(db, async transaction => {
    checkSession();
    if ((await transaction.get(ref)).exists()) return;
    if (!createRole) throw Object.assign(new Error('Google is not linked.'), { code: UNLINKED_GOOGLE });
    checkSession();
    transaction.set(ref, {
      uid: user.uid,
      email,
      role: createRole,
      name: (user.displayName?.trim() || email.split('@')[0] || 'HyGrow member').slice(0, 100),
      createdAt: serverTimestamp(),
    });
  });
}
