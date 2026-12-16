import { useCallback, useEffect } from 'react';
import { AppState } from 'react-native';
import useAppStore from '../store/useAppStore';
import { type User, type UserRole } from '../store/slices/authSlice';
import {
  getCoolifySessionUid, isCoolifySessionOffline, loginCoolifyAccount, logoutCoolifyAccount,
  accountDetailsInput, registerCoolifyAccount, requestCoolifyPasswordReset, restoreCoolifyAccount, supportsCoolifyOfflineRestore, updateCoolifyProfile,
} from '../services/coolifyAccount';

export interface SignupData {
  name: string;
  email: string;
  password: string;
  adminPasskey?: string;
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

export function signedInHomePath(role: UserRole): '/(tabs)/market' | '/(tabs)/dashboard' | '/(tabs)/management' {
  if (role === 'admin') return '/(tabs)/management';
  if (role === 'customer') return '/(tabs)/market';
  return '/(tabs)/dashboard';
}

let coolifyRestore: Promise<void> | undefined;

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
  restoreCoolifySession();
  return;
}

export function AuthBootstrap() {
  useEffect(() => {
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
  }, []);
  return null;
}

export default function useAuth() {
  const user = useAppStore(state => state.user);
  const loading = useAppStore(state => state.loading);
  const authInitialized = useAppStore(state => state.authInitialized);
  const authRestoreError = useAppStore(state => state.authRestoreError);

  const uid = getCoolifySessionUid();
  const isAuthenticated = Boolean(authInitialized && user && uid === user.id);

  const signup = useCallback(async (data: SignupData) => {
    const store = useAppStore.getState();
    store.setLoading(true);
    const { name, email, role, phone, phoneRegion, phoneNumber, password, adminPasskey } = data;
    try {
      const profile = await registerCoolifyAccount({ name, email, role, phone, phoneRegion, phoneNumber, password, ...(role === 'admin' && { adminPasskey }), profileDetails: accountDetailsInput(data) });
      store.login(profile);
      return profile;
    } finally {
      store.setLoading(false);
    }
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const store = useAppStore.getState();
    store.setLoading(true);
    try {
      const profile = await loginCoolifyAccount(email, password);
      store.login(profile);
      return profile;
    } finally {
      store.setLoading(false);
    }
  }, []);

  const resetPassword = useCallback(async (email: string) => {
    return requestCoolifyPasswordReset(email.trim());
  }, []);

  const logout = useCallback(async () => {

    await logoutCoolifyAccount();
    useAppStore.getState().logout();
  }, []);

  const updateProfile = useCallback(async (updates: Partial<User>) => {
    if (!user || getCoolifySessionUid() !== user.id) throw new Error('Sign in to edit your profile.');
    try {
      const profile = await updateCoolifyProfile(user.id, {
        name: updates.name, profileDetails: accountDetailsInput(updates),
      });
      if (useAppStore.getState().user?.id === profile.id) {
        const { name, address, city, state, pincode, farm_name, farm_location } = profile;
        useAppStore.getState().updateUser({ name, address, city, state, pincode, farm_name, farm_location });
      }
    } catch (error) {
      if (!getCoolifySessionUid() && useAppStore.getState().user?.id === user.id) useAppStore.getState().logout();
      throw error;
    }
    return;
  }, [user]);

  return {
    user, isAuthenticated, loading: loading || !authInitialized, authInitialized, authRestoreError, retryAuthRestore,
    signup, login, logout, resetPassword, updateProfile,
  };
}
