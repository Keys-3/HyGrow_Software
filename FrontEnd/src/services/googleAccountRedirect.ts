import { getApps, initializeApp } from 'firebase/app';
import {
  browserPopupRedirectResolver,
  browserSessionPersistence,
  EmailAuthProvider,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  initializeAuth,
  linkWithCredential,
  linkWithRedirect,
  reauthenticateWithRedirect,
  signInWithRedirect,
  updateCurrentUser,
  type Auth,
  type User,
} from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import firebaseApp, { auth } from '../../firebase';
import { ensureGoogleProfile, googleAccountEmail } from './googleAccountProfile';
import { GOOGLE_ACCOUNT_UPDATED, GOOGLE_TAB_LIFETIME, googleTabKey, type GoogleTabRequest } from './googleProvider';

const TAB_APP = 'hygrow-google-tab';
const CALLBACK_KEY = 'hygrow:google-tab-callback';
const PRODUCTION_HOST = 'hygrow-virid.vercel.app';
const provider = new GoogleAuthProvider();
provider.addScope('email');
provider.setCustomParameters({ prompt: 'select_account' });

function readRequest(raw: string | null): GoogleTabRequest {
  const request = raw ? JSON.parse(raw) : null;
  const age = Date.now() - request?.createdAt;
  const knownAction = request?.action === 'link' || request?.action === 'set-password';
  const signIn = request?.action === 'sign-in' && request.uid === null &&
    [undefined, 'farmer', 'customer'].includes(request.createRole);
  if (!(age >= 0 && age < GOOGLE_TAB_LIFETIME) || !(signIn || (knownAction && typeof request.uid === 'string' && request.uid))) {
    throw Object.assign(new Error('This Google request expired.'), { code: 'hygrow/google-tab-expired' });
  }
  return request;
}

function checkPrimarySession(expectedUid: string | null) {
  if ((auth.currentUser?.uid ?? null) !== expectedUid) {
    throw Object.assign(new Error('Your sign-in session changed.'), { code: 'hygrow/google-session-changed' });
  }
}

async function publish(tabAuth: Auth, user: User, expectedUid: string | null) {
  checkPrimarySession(expectedUid);
  await updateCurrentUser(auth, user);
  localStorage.setItem(GOOGLE_ACCOUNT_UPDATED, user.uid);
  localStorage.removeItem(GOOGLE_ACCOUNT_UPDATED);
  await tabAuth.signOut().catch(() => {});
}

export type GoogleTabResult =
  | { action: 'sign-in' | 'link' }
  | { action: 'set-password'; save: (password: string) => Promise<void> };

export async function finishGoogleAccountTab(): Promise<GoogleTabResult> {
  const url = new URL(window.location.href);
  const id = url.searchParams.get('request');
  const key = id && /^[a-f0-9-]{36}$/.test(id) ? googleTabKey(id) : null;
  const callbackKey = key ? `${CALLBACK_KEY}:${id}` : CALLBACK_KEY;
  const pending = key ? sessionStorage.getItem(key) : null;
  const request = readRequest(pending ?? sessionStorage.getItem(callbackKey));
  // Firebase returns to the same URL, so retain the request ID through the
  // redirect and use separate one-use records for starting and returning.
  sessionStorage.removeItem(pending !== null && key ? key : callbackKey);

  await auth.authStateReady();
  checkPrimarySession(request.uid);

  // Keep OAuth credentials isolated until the intended account and profile are validated.
  const authDomain = url.hostname === PRODUCTION_HOST ? PRODUCTION_HOST : firebaseApp.options.authDomain;
  const existing = getApps().find(app => app.name === TAB_APP);
  const tabApp = existing ?? initializeApp({ ...firebaseApp.options, authDomain }, TAB_APP);
  const tabAuth = existing ? getAuth(existing) : initializeAuth(tabApp, {
    persistence: browserSessionPersistence,
    popupRedirectResolver: browserPopupRedirectResolver,
  });
  try {
    if (pending !== null) {
      await tabAuth.authStateReady();
      checkPrimarySession(request.uid);
      const current = auth.currentUser;
      if (current) await updateCurrentUser(tabAuth, current);
      sessionStorage.setItem(callbackKey, JSON.stringify(request));
      if (request.action === 'sign-in') return await signInWithRedirect(tabAuth, provider);
      if (!tabAuth.currentUser) throw new Error('Your sign-in session changed.');
      return await (request.action === 'link'
        ? linkWithRedirect(tabAuth.currentUser, provider)
        : reauthenticateWithRedirect(tabAuth.currentUser, provider));
    }

    const result = await getRedirectResult(tabAuth);
    if (!result) {
      throw Object.assign(new Error('Google sign-in did not complete.'), { code: 'hygrow/google-tab-expired' });
    }
    const user = result.user;
    if (request.action === 'sign-in') {
      if (result.operationType !== 'signIn') throw new Error('Unexpected Google sign-in operation.');
      await ensureGoogleProfile(tabAuth, getFirestore(tabApp), user, request.createRole);
      await publish(tabAuth, user, request.uid);
      return { action: 'sign-in' };
    }

    if (user.uid !== request.uid) throw Object.assign(new Error('Google account mismatch.'), { code: 'auth/user-mismatch' });
    checkPrimarySession(request.uid);
    if (request.action === 'link') {
      if (result.operationType !== 'link') throw new Error('Unexpected Google link operation.');
      await publish(tabAuth, user, request.uid);
      return { action: 'link' };
    }

    if (result.operationType !== 'reauthenticate') throw new Error('Google did not verify this account.');
    const email = googleAccountEmail(user);
    if (!email) {
      throw Object.assign(new Error('Google did not share an email address.'), { code: 'hygrow/google-email-required' });
    }
    return {
      action: 'set-password',
      async save(password) {
        checkPrimarySession(request.uid);
        await linkWithCredential(user, EmailAuthProvider.credential(email, password));
        await publish(tabAuth, user, request.uid);
      },
    };
  } catch (error) {
    sessionStorage.removeItem(callbackKey);
    await tabAuth.signOut().catch(() => {});
    throw error;
  }
}
