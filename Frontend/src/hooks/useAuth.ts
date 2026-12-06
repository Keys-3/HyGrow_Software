import { useCallback, useEffect } from 'react';
import { AppState } from 'react-native';
import {
  onAuthStateChanged,
  type User as FirebaseUser,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
} from 'firebase/auth';
import { doc, onSnapshot, setDoc, serverTimestamp, type DocumentSnapshot } from 'firebase/firestore';
import useAppStore from '../store/useAppStore';
import { auth, db } from '../../firebase';
import { type User, type UserRole } from '../store/slices/authSlice';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { offlineFarmer, isOfflineFailure, profileDeadline } from '../utils/offlineProfile';
import { googleAccountEmail } from '../services/googleAccountProfile';
import {
  usesCoolifyAccounts, getCoolifySessionUid, isCoolifySessionOffline, loginCoolifyAccount, logoutCoolifyAccount,
  accountDetailsInput, registerCoolifyAccount, requestCoolifyPasswordReset, restoreCoolifyAccount, supportsCoolifyOfflineRestore, updateCoolifyProfile,
} from '../services/coolifyAccount';

export interface SignupData {
  name: string;
  email: string;
  password: string;
  role: UserRole;
  phone?: string;
  phoneRegion?: string;
  phoneNumber?: string;
  address?: string;
  city?: string;
  state?: string;
  pincode?: string;
  farm_name?: string;
  farm_location?: string;
  upi_id?: string;
}

const AUTH_INIT_TIMEOUT_MS = 8000;
const OFFLINE_RECHECK_INTERVAL_MS = 60_000;

export function signedInHomePath(role: UserRole): '/(tabs)/market' | '/(tabs)/dashboard' {
  if (role === 'customer') return '/(tabs)/market';
  return '/(tabs)/dashboard';
}

let registration: Promise<void> | undefined;
let coolifyRestore: Promise<void> | undefined;
let activeProfile: {
  user: FirebaseUser;
  ready: Promise<FirebaseUser>;
  stop: () => void;
} | undefined;

function closeProfile() {
  activeProfile?.stop();
  activeProfile = undefined;
}

function connectProfile(firebaseUser: FirebaseUser) {
  if (activeProfile?.user === firebaseUser) return activeProfile.ready;
  closeProfile();

  const store = useAppStore.getState();
  if (store.user?.id !== firebaseUser.uid) store.beginAuthRestore();

  let active = true;
  let unsubscribe = () => {};
  const isCurrent = () => active && auth.currentUser === firebaseUser;
  const offlineKey = `hygrow-offline-farmer:${firebaseUser.uid}`;
  const accountEmail = googleAccountEmail(firebaseUser);

  function publish(snapshot: DocumentSnapshot, adminClaim: boolean) {
    if (!isCurrent()) return;
    const data = snapshot.data();
    const user: User = {
      id: firebaseUser.uid,
      email: data?.email || accountEmail || '',
      name: data?.name || firebaseUser.displayName || 'User',
      role: adminClaim || data?.role === 'admin' ? 'admin' : data?.role === 'customer' ? 'customer' : 'farmer',
      phone: data?.phone,
      address: data?.address,
      city: data?.city,
      state: data?.state,
      pincode: data?.pincode,
      farm_name: data?.farm_name,
      farm_location: data?.farm_location,
      farm_size: data?.farm_size,
      crops: data?.crops,
      experience: data?.experience,
      upi_id: data?.upi_id,
      avatar_url: data?.avatar_url,
      created_at: data?.createdAt?.toDate?.()?.toISOString?.(),
      preferences: data?.preferences,
    };
    useAppStore.getState().login(user);
    void useAppStore.getState().syncPendingSensorFlags();
    const cachedFarmer = offlineFarmer(user, firebaseUser.uid, accountEmail);
    void (cachedFarmer
      ? AsyncStorage.setItem(offlineKey, JSON.stringify(cachedFarmer))
      : AsyncStorage.removeItem(offlineKey)).catch(() => {});
  }

  const ready = (async () => {
    // Account creation signs into Firebase before the role document is written.
    await registration;
    if (!isCurrent()) throw new Error('The sign-in session changed.');

    let latest: DocumentSnapshot | undefined;
    let initialComplete = false;
    let adminClaim = false;
    const serverProfile = new Promise<DocumentSnapshot>((resolve, reject) => {
      unsubscribe = onSnapshot(doc(db, 'users', firebaseUser.uid), { includeMetadataChanges: true }, snapshot => {
        if (!isCurrent() || snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
        latest = snapshot;
        resolve(snapshot);
        if (initialComplete) publish(snapshot, adminClaim);
      }, reject);
    });
    const claims = firebaseUser.getIdTokenResult().then(token => {
      adminClaim = token.claims.admin === true;
      if (initialComplete && latest) publish(latest, adminClaim);
    });

    try {
      const [snapshot] = await profileDeadline(Promise.all([serverProfile, claims]));
      if (!isCurrent()) throw new Error('The sign-in session changed.');
      publish(latest || snapshot, adminClaim);
      initialComplete = true;
      return firebaseUser;
    } catch (error) {
      let cached: User | null = null;
      if (isOfflineFailure(error)) {
        try {
          const stored = await AsyncStorage.getItem(offlineKey);
          cached = offlineFarmer(stored ? JSON.parse(stored) : null, firebaseUser.uid, accountEmail);
        } catch { /* A missing or damaged profile cannot restore a session. */ }
      }
      if (!isCurrent()) throw new Error('The sign-in session changed.');
      initialComplete = true;
      if (latest && isOfflineFailure(error)) {
        publish(latest, adminClaim);
        return firebaseUser;
      }
      if (cached) {
        useAppStore.getState().login(cached);
        void useAppStore.getState().syncPendingSensorFlags();
        return firebaseUser;
      }
      useAppStore.setState({
        authRestoreError: isOfflineFailure(error)
          ? 'You are still signed in. Check your connection to finish restoring your profile.'
          : 'Could not verify your profile. Try restoring your session again.',
        loading: false,
      });
      throw error;
    }
  })();

  activeProfile = { user: firebaseUser, ready, stop: () => { active = false; unsubscribe(); } };
  return ready;
}

function restoreCoolifySession(revalidate = false) {
  const store = useAppStore.getState();
  if (coolifyRestore || (store.authInitialized && (!revalidate || !store.user))) return;
  if (!revalidate || !store.authInitialized) useAppStore.setState({ authRestoreError: null, loading: true });
  coolifyRestore = restoreCoolifyAccount().then(profile => {
    const current = useAppStore.getState();
    if (!revalidate && current.authInitialized) return;
    if (profile && getCoolifySessionUid() === profile.id) {
      if (!isCoolifySessionOffline() || current.user?.id !== profile.id) store.login(profile);
    } else if (!current.authInitialized || (current.user && !getCoolifySessionUid())) {
      store.logout();
    }
  }).catch(error => {
    if (!useAppStore.getState().authInitialized) {
      useAppStore.setState({ authRestoreError: error.message || 'Could not restore your session. Try again.', loading: false });
    }
  }).finally(() => { coolifyRestore = undefined; });
}

function retryAuthRestore() {
  if (usesCoolifyAccounts) {
    restoreCoolifySession();
    return;
  }
  const user = auth.currentUser;
  if (!useAppStore.getState().authRestoreError || !user || user.isAnonymous) return;
  closeProfile();
  void connectProfile(user).catch(() => {});
}

export function AuthBootstrap() {
  useEffect(() => {
    if (usesCoolifyAccounts) {
      restoreCoolifySession();
      if (!supportsCoolifyOfflineRestore) return;
      const resume = AppState.addEventListener('change', state => {
        if (state === 'active') restoreCoolifySession(true);
      });
      const reconnect = setInterval(() => {
        const current = useAppStore.getState();
        if (AppState.currentState === 'active' && (isCoolifySessionOffline() || (!current.authInitialized && current.authRestoreError))) {
          restoreCoolifySession(true);
        }
      }, OFFLINE_RECHECK_INTERVAL_MS);
      return () => {
        clearInterval(reconnect);
        resume.remove();
      };
    }
    const deadline = setTimeout(() => {
      if (!useAppStore.getState().authInitialized) {
        useAppStore.setState({ authRestoreError: 'Still restoring your session. Check your connection.' });
      }
    }, AUTH_INIT_TIMEOUT_MS);
    const unsubscribe = onAuthStateChanged(auth, firebaseUser => {
      clearTimeout(deadline);
      if (firebaseUser && !firebaseUser.isAnonymous) {
        // Login and signup reuse this same profile resolution.
        void connectProfile(firebaseUser).catch(() => {});
      } else {
        closeProfile();
        useAppStore.getState().logout();
      }
    }, () => {
      clearTimeout(deadline);
      closeProfile();
      useAppStore.setState({ authRestoreError: 'Could not restore your session. Try again.', loading: false });
    });
    const resume = AppState.addEventListener('change', state => {
      if (state === 'active') {
        retryAuthRestore();
        void useAppStore.getState().syncPendingSensorFlags();
      }
    });
    return () => {
      clearTimeout(deadline);
      unsubscribe();
      resume.remove();
      closeProfile();
    };
  }, []);
  return null;
}

export async function completeAuthRegistration(operation: () => Promise<FirebaseUser>) {
  if (registration) throw new Error('An account setup is already in progress.');
  let finish = () => {};
  registration = new Promise<void>(resolve => { finish = resolve; });
  let firebaseUser: FirebaseUser;
  try {
    firebaseUser = await operation();
  } finally {
    registration = undefined;
    finish();
  }
  return connectProfile(firebaseUser);
}

export default function useAuth() {
  const user = useAppStore(state => state.user);
  const loading = useAppStore(state => state.loading);
  const authInitialized = useAppStore(state => state.authInitialized);
  const authRestoreError = useAppStore(state => state.authRestoreError);
  const firebaseUser = usesCoolifyAccounts ? null : auth.currentUser;
  const uid = usesCoolifyAccounts ? getCoolifySessionUid() : !firebaseUser?.isAnonymous ? firebaseUser?.uid : null;
  const isAuthenticated = Boolean(authInitialized && user && uid === user.id);

  const signup = useCallback(async (data: SignupData) => {
    if (data.role !== 'farmer' && data.role !== 'customer') throw new Error('Select a farmer or buyer account.');
    const store = useAppStore.getState();
    store.setLoading(true);
    if (usesCoolifyAccounts) {
      const { name, email, role, phone, phoneRegion, phoneNumber, password } = data;
      try {
        const profile = await registerCoolifyAccount({ name, email, role, phone, phoneRegion, phoneNumber, password, profileDetails: accountDetailsInput(data) });
        store.login(profile);
        return profile;
      } finally {
        store.setLoading(false);
      }
    }
    let firebaseUser: FirebaseUser | undefined;
    let profileCreated = false;
    try {
      return await completeAuthRegistration(async () => {
        ({ user: firebaseUser } = await createUserWithEmailAndPassword(auth, data.email, data.password));
        await setDoc(doc(db, 'users', firebaseUser.uid), {
        uid: firebaseUser.uid,
        email: firebaseUser.email || data.email,
        name: data.name,
        role: data.role,
        phone: data.phone || null,
        address: data.address || null,
        city: data.city || null,
        state: data.state || null,
        pincode: data.pincode || null,
        farm_name: data.role === 'farmer' ? data.farm_name || null : null,
        farm_location: data.role === 'farmer' ? data.farm_location || null : null,
        upi_id: data.role === 'farmer' ? data.upi_id || null : null,
        createdAt: serverTimestamp(),
        });
        profileCreated = true;
        return firebaseUser;
      });
    } catch (error: any) {
      if (!profileCreated && firebaseUser && auth.currentUser === firebaseUser) {
        closeProfile();
        await signOut(auth).catch(() => {});
      }
      store.setLoading(false);
      throw new Error(getFriendlyErrorMessage(error.code));
    }
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const store = useAppStore.getState();
    store.setLoading(true);
    if (usesCoolifyAccounts) {
      try {
        const profile = await loginCoolifyAccount(email, password);
        store.login(profile);
        return profile;
      } finally {
        store.setLoading(false);
      }
    }
    try {
      const credential = await signInWithEmailAndPassword(auth, email, password);
      return await connectProfile(credential.user);
    } catch (error: any) {
      if (!auth.currentUser || useAppStore.getState().authInitialized) store.setLoading(false);
      throw new Error(getFriendlyErrorMessage(error.code));
    }
  }, []);

  const resetPassword = useCallback(async (email: string) => {
    if (usesCoolifyAccounts) return requestCoolifyPasswordReset(email.trim());
    try {
      await sendPasswordResetEmail(auth, email.trim(), {
        url: 'https://hygrow-virid.vercel.app/login',
      });
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code === 'auth/user-not-found') return;
      if (code === 'auth/invalid-email') throw new Error('Enter a valid email address.');
      if (code === 'auth/too-many-requests') throw new Error('Too many attempts. Try again later.');
      throw new Error('Could not send a reset link. Check your connection and try again.');
    }
  }, []);

  const logout = useCallback(async () => {
    if (!usesCoolifyAccounts) return signOut(auth);
    await logoutCoolifyAccount();
    useAppStore.getState().logout();
  }, []);

  const updateProfile = useCallback(async (updates: Partial<User>) => {
    if (usesCoolifyAccounts) {
      if (!user || getCoolifySessionUid() !== user.id) throw new Error('Sign in to edit your profile.');
      try {
        const profile = await updateCoolifyProfile(user.id, {
          name: updates.name, phone: updates.phone, profileDetails: accountDetailsInput(updates),
        });
        if (useAppStore.getState().user?.id === profile.id) {
          const { name, phone, address, city, state, pincode, farm_name, farm_location } = profile;
          useAppStore.getState().updateUser({ name, phone, address, city, state, pincode, farm_name, farm_location });
        }
      } catch (error) {
        if (!getCoolifySessionUid() && useAppStore.getState().user?.id === user.id) useAppStore.getState().logout();
        throw error;
      }
      return;
    }
    if (!user || auth.currentUser?.uid !== user.id) throw new Error('Sign in to edit your profile.');
    const session = auth.currentUser;
    const allowed = ['name', 'phone', 'address', 'city', 'state', 'pincode', 'farm_name', 'farm_location', 'farm_size', 'crops', 'experience', 'upi_id', 'avatar_url', 'preferences'];
    if (Object.keys(updates).some(key => !allowed.includes(key))) throw new Error('Profile identity and permissions cannot be edited.');
    const fields = Object.fromEntries(Object.entries(updates).filter(([, value]) => value !== undefined));
    await setDoc(doc(db, 'users', user.id), fields, { merge: true });
    if (auth.currentUser === session && useAppStore.getState().user?.id === user.id) {
      useAppStore.getState().updateUser(fields);
    }
  }, [user]);

  return {
    user, isAuthenticated, loading: loading || !authInitialized, authInitialized, authRestoreError, retryAuthRestore,
    signup, login, logout, resetPassword, updateProfile,
  };
}

function getFriendlyErrorMessage(errorCode: string): string {
  switch (errorCode) {
    case 'auth/user-not-found':
      return 'No account found with this email';
    case 'auth/wrong-password':
      return 'Incorrect password';
    case 'auth/invalid-email':
      return 'Invalid email address';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists';
    case 'auth/weak-password':
      return 'Password should be at least 6 characters';
    case 'auth/invalid-credential':
      return 'Invalid email or password';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Try again later';
    case 'auth/network-request-failed':
      return 'Network error. Check your connection';
    case 'unavailable':
    case 'profile/offline-timeout':
      return 'Could not load your profile. Check your connection and try again.';
    default:
      return 'Authentication failed. Please try again';
  }
}
