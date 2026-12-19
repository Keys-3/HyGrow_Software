import { createDefaultFarmerFeatures } from './settingsSlice';
import type { StateCreator } from 'zustand';
import type { StoreState } from '../useAppStore';
import type { SensorSet } from '../../utils/sensorSets';
import { isRetiredDemoDeviceId, restoreAccountSensorSets } from '../../utils/deviceAssignment';
import { normalizeSensorPreferences } from '../../utils/sensorPreferences';
import type { NotificationPreferences } from '../../utils/notificationPreferences';

export type UserRole = 'farmer' | 'customer' | 'admin';

export type DeliveryAddress = {
  label: string; recipient: string; phone: string; address: string; city: string; state: string; pincode: string;
};

export interface User {
  deliveryAddresses?: DeliveryAddress[];
  addressBookRevision?: number;
  id: string;
  email: string;
  name: string;
  role: UserRole;
  hasPassword?: boolean;
  googleLinked?: boolean;
  emailVerified?: boolean;
  phoneVerificationRequired?: boolean;
  phoneVerified?: boolean;
  avatar_url?: string;
  phone?: string;
  phoneRegion?: string;
  phoneCountryCode?: string;
  phoneNationalNumber?: string;
  address?: string;
  city?: string;
  state?: string;
  pincode?: string;
  farm_name?: string;
  farm_location?: string;
  farm_size?: string;
  crops?: string;
  experience?: string;
  upi_id?: string;
  created_at?: string;
  preferences?: {
    notifications?: NotificationPreferences;
    isDarkMode?: boolean;
    deviceId?: string;
    deviceIdsBySet?: Record<string, string>;
    farmerFeatures?: StoreState['farmerFeatures'];
    sensorSets?: SensorSet[];
  };
}

export interface AuthSlice {
  user: User | null;
  isAuthenticated: boolean;
  loading: boolean;
  authInitialized: boolean;
  authRestoreError: string | null;
  accountSettingsByUid: Record<string, AccountSettings>;

  login: (user: User) => void;
  logout: () => void;
  beginAuthRestore: () => void;
  setUser: (user: User | null) => void;
  updateUser: (updates: Partial<User>) => void;
  setLoading: (loading: boolean) => void;
}

export type AccountSettings = Pick<StoreState,
  'sensorSets' | 'connectionMode' | 'localDevice' | 'farmerFeatures'>;

export function rememberAccountSettings(state: StoreState) {
  const { accountSettingsByUid, user, sensorSets, connectionMode, localDevice, farmerFeatures } = state;
  if (!user) return accountSettingsByUid;
  return { ...accountSettingsByUid, [user.id]: { sensorSets, connectionMode, localDevice, farmerFeatures } };
}

const clearedSession = () => ({
  farmerFeatures: createDefaultFarmerFeatures(),
  sensorSets: [],
  sensorData: null, lastUpdated: null, isDeviceOnline: false,
  connectionMode: 'auto' as const, activeSource: 'none' as const,
  cloudFallback: false,
  localDevice: null, discoveredDevices: [], isSearchingLocal: false,
  adminSelectedFarmerId: null, adminSelectedCustomerId: null,
});

export const createAuthSlice: StateCreator<StoreState, [], [], AuthSlice> = (set, get) => ({
  user: null,
  isAuthenticated: false,
  loading: false,
  authInitialized: false,
  authRestoreError: null,
  accountSettingsByUid: {},
  login: (user: User) => set(state => {
    const changed = state.user?.id !== user.id;
    const accountSettingsByUid = changed ? rememberAccountSettings(state) : state.accountSettingsByUid;
    const restored = changed ? accountSettingsByUid[user.id] : undefined;
    const preferences = user.preferences;
    const cachedSets = preferences?.sensorSets ?? restored?.sensorSets ?? (changed ? [] : state.sensorSets);
    const savedAssignments = state.deviceIdsBySet[user.id];
    const cloudAssignments = Object.entries(preferences?.deviceIdsBySet ?? {}).filter(([, id]) => typeof id === 'string' && id.trim() && !isRetiredDemoDeviceId(id));
    const deviceIdsBySet = cloudAssignments.length ? {
      ...state.deviceIdsBySet,
      [user.id]: { ...savedAssignments, ...Object.fromEntries(cloudAssignments) },
    } : state.deviceIdsBySet;
    const assignments = { user, deviceIds: state.deviceIds, deviceIdsBySet };
    const sensorSets = restoreAccountSensorSets(assignments, cachedSets);
    const features = preferences?.farmerFeatures ?? restored?.farmerFeatures ?? (changed ? undefined : state.farmerFeatures);
    const featureDefaults = createDefaultFarmerFeatures();
    const farmerFeatures = {
      sensors: normalizeSensorPreferences({ ...features?.sensors, ...state.pendingSensorFlagsByUid?.[user.id] }),
      aiTools: { ...featureDefaults.aiTools, ...features?.aiTools },
      inventory: { ...featureDefaults.inventory, ...features?.inventory },
      analytics: { ...featureDefaults.analytics, ...features?.analytics },
    };
    return {
      ...(changed ? clearedSession() : {}),
      ...(restored && { connectionMode: restored.connectionMode ?? 'auto', localDevice: restored.localDevice ?? null }),
      accountSettingsByUid,
      user, isAuthenticated: true, loading: false, authInitialized: true, authRestoreError: null,
      sensorSets,
      farmerFeatures,
      ...(typeof preferences?.isDarkMode === 'boolean' && { isDarkMode: preferences.isDarkMode }),
      deviceIdsBySet,
    };
  }),
  logout: () => set(state => ({
    ...clearedSession(), accountSettingsByUid: rememberAccountSettings(state),
    user: null, isAuthenticated: false, loading: false, authInitialized: true, authRestoreError: null,
  })),
  beginAuthRestore: () => set(state => ({
    ...clearedSession(), accountSettingsByUid: rememberAccountSettings(state),
    user: null, isAuthenticated: false, loading: true, authInitialized: false, authRestoreError: null,
  })),
  setUser: (user: User | null) => {
    if (user) get().login(user);
    else get().logout();
  },
  updateUser: (updates: Partial<User>) => set(state => ({
    user: state.user ? { ...state.user, ...updates, id: state.user.id, role: state.user.role, email: state.user.email } : null,
  })),
  setLoading: (loading: boolean) => set({ loading }),
});
