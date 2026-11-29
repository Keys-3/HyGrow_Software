import { useState } from 'react';
import {
  EmailAuthProvider,
  linkWithCredential,
  reauthenticateWithCredential,
  signOut,
  unlink as unlinkProvider,
  updatePassword,
  type User,
} from 'firebase/auth';
import { doc, runTransaction, serverTimestamp } from 'firebase/firestore';
import { auth, db } from '../../firebase';
import useAppStore from '../store/useAppStore';
import { googleConfigured, linkGoogle, reauthenticateGoogle, signInWithGoogle } from '../services/googleProvider';
import { completeAuthRegistration } from './useAuth';

const GOOGLE = 'google.com';
const PASSWORD = 'password';
const UNLINKED_GOOGLE = 'hygrow/google-unlinked';

function hasProvider(user: User | null, providerId: string) {
  return user?.providerData.some(provider => provider.providerId === providerId) ?? false;
}

function sameSession(user: User) {
  if (auth.currentUser?.uid !== user.uid) throw new Error('Your session changed. Try again.');
}

const messages: Record<string, string> = {
  [UNLINKED_GOOGLE]: 'Google is not linked. Sign in with your email and password, then link Google in Settings. New to HyGrow? Choose Create account.',
  'auth/popup-blocked': 'Allow pop-ups for HyGrow and try again.',
  'auth/unauthorized-domain': 'Google sign-in is unavailable on this website address.',
  'auth/operation-not-allowed': 'This sign-in method is unavailable.',
  'auth/account-exists-with-different-credential': 'Sign in using your existing method, then link Google in Settings.',
  'auth/credential-already-in-use': 'That Google account is linked to a different HyGrow account.',
  'auth/email-already-in-use': 'That email is already used by another HyGrow account.',
  'auth/wrong-password': 'Your current password is incorrect.',
  'auth/invalid-credential': 'The credentials could not be verified.',
  'auth/user-mismatch': 'Choose the Google account linked to this HyGrow account.',
  'auth/weak-password': 'Choose a stronger password.',
  'auth/requires-recent-login': 'Sign in again before changing your sign-in methods.',
  'auth/network-request-failed': 'Check your connection and try again.',
  'auth/too-many-requests': 'Too many attempts. Please try again later.',
  DEVELOPER_ERROR: 'Google sign-in is unavailable in this build.',
  PLAY_SERVICES_NOT_AVAILABLE: 'Google Play Services is unavailable or needs an update.',
};

export function googleAccountError(error: unknown, fallback = 'Unable to complete the account change. Try again.') {
  const code = (error as { code?: string } | null)?.code;
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return '';
  return (code && messages[code]) || fallback;
}

async function ensureProfile(user: User, createRole?: 'farmer' | 'customer') {
  const email = user.email;
  if (!email) throw new Error('The Google account needs an email address.');
  const ref = doc(db, 'users', user.uid);
  await runTransaction(db, async transaction => {
    sameSession(user);
    if ((await transaction.get(ref)).exists()) return;
    if (!createRole) throw Object.assign(new Error('Google is not linked.'), { code: UNLINKED_GOOGLE });
    sameSession(user);
    transaction.set(ref, {
      uid: user.uid,
      email,
      role: createRole,
      name: (user.displayName?.trim() || email.split('@')[0] || 'HyGrow member').slice(0, 100),
      createdAt: serverTimestamp(),
    });
  });
}

export function useGoogleAccount() {
  const sessionUid = useAppStore(state => state.user?.id);
  const [, refresh] = useState(0);
  const user = auth.currentUser?.uid === sessionUid ? auth.currentUser : null;

  function requireUser() {
    if (!user) throw new Error('Sign in again and retry.');
    sameSession(user);
    return user;
  }

  return {
    configured: googleConfigured,
    linked: hasProvider(user, GOOGLE),
    hasPassword: hasProvider(user, PASSWORD),
    async signIn(createRole?: 'farmer' | 'customer') {
      return completeAuthRegistration(async () => {
        const credential = await signInWithGoogle();
        try {
          await ensureProfile(credential.user, createRole);
        } catch (error) {
          if (auth.currentUser === credential.user) await signOut(auth).catch(() => {});
          throw error;
        }
        return credential.user;
      });
    },
    async link() {
      const current = requireUser();
      if (!hasProvider(current, GOOGLE)) await linkGoogle(current);
      refresh(value => value + 1);
    },
    async unlink() {
      const current = requireUser();
      if (!hasProvider(current, PASSWORD)) throw new Error('Set a password before unlinking Google.');
      await unlinkProvider(current, GOOGLE);
      refresh(value => value + 1);
    },
    async changePassword(currentPassword: string, newPassword: string) {
      const current = requireUser();
      if (!current.email || newPassword.length < 6) throw new Error('Enter a new password with at least 6 characters.');
      if (hasProvider(current, PASSWORD)) {
        await reauthenticateWithCredential(current, EmailAuthProvider.credential(current.email, currentPassword));
        sameSession(current);
        await updatePassword(current, newPassword);
      } else {
        await reauthenticateGoogle(current);
        sameSession(current);
        await linkWithCredential(current, EmailAuthProvider.credential(current.email, newPassword));
      }
      refresh(value => value + 1);
    },
  };
}
