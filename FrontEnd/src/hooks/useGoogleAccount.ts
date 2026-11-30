import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import {
  EmailAuthProvider,
  linkWithCredential,
  reauthenticateWithCredential,
  reload,
  signOut,
  unlink as unlinkProvider,
  updatePassword,
  type User,
} from 'firebase/auth';
import { auth, db } from '../../firebase';
import useAppStore from '../store/useAppStore';
import { googleConfigured, linkGoogle, onGoogleAccountUpdated, startGoogleAccount, reauthenticateGoogle, signInWithGoogle } from '../services/googleProvider';
import { ensureGoogleProfile, googleAccountEmail, UNLINKED_GOOGLE, type GoogleSignupRole } from '../services/googleAccountProfile';
import { completeAuthRegistration } from './useAuth';
import { usesCoolifyAccounts } from '../services/coolifyAccount';

const GOOGLE = 'google.com';
const PASSWORD = 'password';

function hasProvider(user: User | null, providerId: string) {
  return user?.providerData.some(provider => provider.providerId === providerId) ?? false;
}

function sameSession(user: User) {
  if (auth.currentUser?.uid !== user.uid) throw new Error('Your session changed. Try again.');
}

const messages: Record<string, string> = {
  [UNLINKED_GOOGLE]: 'This Google account is not linked to HyGrow. Sign in with your email and password, then go to Settings to link Google. New to HyGrow? Choose Create account.',
  'hygrow/google-session-changed': 'Your sign-in session changed. Return to HyGrow and try again.',
  'hygrow/google-callback-failed': 'Google could not return to HyGrow. Try again and keep the sign-in window open.',
  'hygrow/google-token-exchange': 'HyGrow could not verify the response from Google. Check your connection and try again.',
  'hygrow/google-email-required': 'Google did not share an email address. Try another Google account.',
  'hygrow/google-tab-expired': 'This Google session expired or was canceled. Return to HyGrow to start again.',
  'auth/unauthorized-domain': 'Google sign-in is unavailable on this website address.',
  'auth/operation-not-allowed': 'This sign-in method is unavailable.',
  'auth/account-exists-with-different-credential': 'This Google account is not linked to your HyGrow account. Sign in using your existing method, then go to Settings to link Google.',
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
  '10': 'Google sign-in is unavailable in this build.',
  PLAY_SERVICES_NOT_AVAILABLE: 'Google Play Services is unavailable or needs an update.',
};

export function googleAccountError(error: unknown, fallback = 'Unable to complete the account change. Try again.') {
  const code = (error as { code?: string } | null)?.code;
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return '';
  return (code && messages[code]) || fallback;
}

export function useGoogleAccount() {
  const sessionUid = useAppStore(state => state.user?.id);
  const [, refresh] = useState(0);
  const user = !usesCoolifyAccounts && auth.currentUser?.uid === sessionUid ? auth.currentUser : null;
  useEffect(() => {
    if (Platform.OS !== 'web' || !user) return;
    return onGoogleAccountUpdated(() => {
      void reload(user).catch(() => {}).finally(() => refresh(value => value + 1));
    });
  }, [user]);

  function requireUser() {
    if (!user) throw new Error('Sign in again and retry.');
    sameSession(user);
    return user;
  }

  return {
    configured: !usesCoolifyAccounts && googleConfigured,
    linked: hasProvider(user, GOOGLE),
    hasPassword: hasProvider(user, PASSWORD),
    async signIn(createRole?: GoogleSignupRole) {
      if (usesCoolifyAccounts) throw new Error('Google sign-in is unavailable on this deployment.');
      if (Platform.OS === 'web') return startGoogleAccount('sign-in', createRole);
      return completeAuthRegistration(async () => {
        const credential = await signInWithGoogle();
        try {
          await ensureGoogleProfile(auth, db, credential.user, createRole);
        } catch (error) {
          if (auth.currentUser === credential.user) await signOut(auth).catch(() => {});
          throw error;
        }
        return credential.user;
      });
    },
    async link() {
      const current = requireUser();
      if (Platform.OS === 'web' && !hasProvider(current, GOOGLE)) {
        startGoogleAccount('link');
        return false;
      }
      if (!hasProvider(current, GOOGLE)) await linkGoogle(current);
      refresh(value => value + 1);
      return true;
    },
    async unlink() {
      const current = requireUser();
      if (!hasProvider(current, PASSWORD)) throw new Error('Set a password before unlinking Google.');
      await unlinkProvider(current, GOOGLE);
      refresh(value => value + 1);
    },
    async changePassword(currentPassword: string, newPassword: string) {
      const current = requireUser();
      if (newPassword.length < 6) throw new Error('Enter a new password with at least 6 characters.');
      if (hasProvider(current, PASSWORD)) {
        if (!current.email) throw new Error('Your account is missing an email address.');
        await reauthenticateWithCredential(current, EmailAuthProvider.credential(current.email, currentPassword));
        sameSession(current);
        await updatePassword(current, newPassword);
      } else {
        await reauthenticateGoogle(current);
        sameSession(current);
        const email = googleAccountEmail(current);
        if (!email) {
          throw Object.assign(new Error('Google did not share an email address.'), { code: 'hygrow/google-email-required' });
        }
        await linkWithCredential(current, EmailAuthProvider.credential(email, newPassword));
      }
      refresh(value => value + 1);
    },
    openPasswordSetup() {
      requireUser();
      startGoogleAccount('set-password');
    },
  };
}
