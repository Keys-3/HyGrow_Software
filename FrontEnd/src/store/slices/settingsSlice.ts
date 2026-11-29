import type { StateCreator } from 'zustand';
import { StoreState } from '../useAppStore';
import { db } from '../../../firebase';
import { doc, FieldPath, updateDoc } from 'firebase/firestore';
import { applySensorSetThresholds, DEFAULT_SENSOR_SETS, SensorSet, SensorSetThresholds, withoutRetiredSensorFields } from '../../utils/sensorSets';
import { isRetiredDemoDeviceId } from '../../utils/deviceAssignment';
import { normalizeSensorPreferences, SENSOR_CHANNELS, type SensorPreferences } from '../../utils/sensorPreferences';

export interface SettingsSlice {
  deviceIds: Record<string, string>;
  deviceIdsBySet: Record<string, Record<string, string>>;
  pendingSensorFlagsByUid: Record<string, Partial<SensorPreferences>>;
  syncPendingSensorFlags: () => Promise<void>;
  setDeviceId: (setId: string, id: string) => void;
  sensorSets: SensorSet[];
  activeSensorSetId: string;
  setActiveSensorSetId: (id: string) => void;
  saveSensorSet: (sensorSet: SensorSet) => Promise<void>;
  deleteSensorSet: (id: string) => Promise<void>;
  updateSensorSetThresholds: (id: string, thresholds: SensorSetThresholds) => Promise<void>;
  isDarkMode: boolean;
  toggleTheme: () => Promise<void>;
  adminSelectedFarmerId: string | null;
  setAdminSelectedFarmerId: (id: string | null) => void;
  adminSelectedCustomerId: string | null;
  setAdminSelectedCustomerId: (id: string | null) => void;
  farmerFeatures: {
    sensors: SensorPreferences;
    aiTools: {
      enabled: boolean;
      diseaseDetection: boolean;
      yieldPrediction: boolean;
    };
    inventory: {
      enabled: boolean;
    };
    analytics: {
      enabled: boolean;
    };
  };
  toggleFarmerFeature: (category: keyof SettingsSlice['farmerFeatures']) => void;
  toggleFarmerSubFeature: (category: 'sensors' | 'aiTools', feature: string) => void;
}

export const createDefaultFarmerFeatures = (): SettingsSlice['farmerFeatures'] => ({
  sensors: normalizeSensorPreferences(),
  aiTools: {
    enabled: true,
    diseaseDetection: true,
    yieldPrediction: true,
  },
  inventory: {
    enabled: true,
  },
  analytics: {
    enabled: true,
  },
});

type SettingsCreator = StateCreator<StoreState, [], [], SettingsSlice>;
const syncingAccounts = new Set<string>();
function toggleSensorFlag(key: keyof SensorPreferences, set: Parameters<SettingsCreator>[0], get: Parameters<SettingsCreator>[1]) {
  set(state => {
    const uid = state.user?.id;
    const value = !state.farmerFeatures.sensors[key];
    return {
      farmerFeatures: { ...state.farmerFeatures, sensors: { ...state.farmerFeatures.sensors, [key]: value } },
      ...(uid && { pendingSensorFlagsByUid: {
        ...state.pendingSensorFlagsByUid, [uid]: { ...state.pendingSensorFlagsByUid[uid], [key]: value },
      } }),
    };
  });
  void get().syncPendingSensorFlags();
}

export const createSettingsSlice: SettingsCreator = (set, get) => ({
  deviceIds: {},
  deviceIdsBySet: {},
  pendingSensorFlagsByUid: {},
  syncPendingSensorFlags: async () => {
    const uid = get().user?.id;
    if (!uid || syncingAccounts.has(uid)) return;
    syncingAccounts.add(uid);
    try {
      while (get().user?.id === uid) {
        const flags = Object.entries(get().pendingSensorFlagsByUid[uid] ?? {}).filter(([key, value]) =>
          typeof value === 'boolean' && (key === 'enabled' || Object.hasOwn(SENSOR_CHANNELS, key)));
        if (!flags.length) break;
        const updates = Object.fromEntries(flags.map(([key, value]) => [`preferences.farmerFeatures.sensors.${key}`, value]));
        await updateDoc(doc(db, 'users', uid), updates);
        set(state => {
          const pending = { ...state.pendingSensorFlagsByUid[uid] };
          for (const [key, value] of flags) {
            const channel = key as keyof SensorPreferences;
            if (pending[channel] === value) delete pending[channel];
          }
          const pendingByUid = { ...state.pendingSensorFlagsByUid };
          if (Object.keys(pending).length) pendingByUid[uid] = pending;
          else delete pendingByUid[uid];
          return { pendingSensorFlagsByUid: pendingByUid };
        });
      }
    } catch (error) {
      console.warn('Sensor visibility was saved on this device and will be retried:', error);
    } finally {
      syncingAccounts.delete(uid);
    }
  },
  setDeviceId: (setId, id) => {
    const user = get().user;
    if (!user || !['farmer', 'admin'].includes(user.role)) throw new Error('Sign in to assign an IoT device.');
    if (!get().sensorSets.some((sensorSet) => sensorSet.id === setId)) throw new Error('Select a sensor set.');
    const value = id.trim();
    if (!value || value.includes('/') || value === '.' || value === '..') throw new Error('Enter one device ID without slashes.');
    if (isRetiredDemoDeviceId(value)) throw new Error('Enter the exact Firebase device ID.');
    set(state => ({
      deviceIdsBySet: {
        ...state.deviceIdsBySet,
        [user.id]: { ...state.deviceIdsBySet[user.id], [setId]: value },
      },
    }));
    void updateDoc(doc(db, 'users', user.id), new FieldPath('preferences', 'deviceIdsBySet', setId), value).catch((error) => console.warn('Could not sync the device assignment:', error));
  },
  sensorSets: DEFAULT_SENSOR_SETS,
  activeSensorSetId: 'set-main',
  setActiveSensorSetId: (id: string) => {
    const sets = get().sensorSets || DEFAULT_SENSOR_SETS;
    const targetSet = sets.find((s) => s.id === id);
    if (!targetSet) return;
    set({ activeSensorSetId: id });
  },
  saveSensorSet: async (newOrUpdatedSet: SensorSet) => {
    newOrUpdatedSet = withoutRetiredSensorFields(newOrUpdatedSet);
    for (const range of Object.values(newOrUpdatedSet.thresholds)) {
      if (range && (!Number.isFinite(range.min) || !Number.isFinite(range.max) || range.min >= range.max)) {
        throw new Error('Each threshold needs a numeric minimum lower than its maximum.');
      }
    }
    const currentSets = get().sensorSets || DEFAULT_SENSOR_SETS;
    const exists = currentSets.some((s) => s.id === newOrUpdatedSet.id);
    const updatedSets = (exists
      ? currentSets.map((s) => (s.id === newOrUpdatedSet.id ? newOrUpdatedSet : s))
      : [...currentSets, newOrUpdatedSet]).map(withoutRetiredSensorFields);

    set({ sensorSets: updatedSets });

    const user = get().user;
    if (user?.id) {
      await updateDoc(doc(db, 'users', user.id), { 'preferences.sensorSets': updatedSets });
    }
  },
  deleteSensorSet: async (id: string) => {
    const currentSets = get().sensorSets || DEFAULT_SENSOR_SETS;
    const updatedSets = currentSets.filter((s) => s.id !== id).map(withoutRetiredSensorFields);
    const nextActive = get().activeSensorSetId === id ? (updatedSets[0]?.id || '') : get().activeSensorSetId;
    set({ sensorSets: updatedSets, activeSensorSetId: nextActive });

    const user = get().user;
    if (user?.id) {
      try {
        await updateDoc(doc(db, 'users', user.id), {
          'preferences.sensorSets': updatedSets,
        });
      } catch (err) {
        throw err;
      }
    }
  },
  updateSensorSetThresholds: async (id: string, thresholds: SensorSetThresholds) => {
    const set = get().sensorSets.find(item => item.id === id);
    if (set) await get().saveSensorSet(applySensorSetThresholds(set, thresholds));
  },
  isDarkMode: true,
  toggleTheme: async () => {
    const nextIsDarkMode = !get().isDarkMode;
    const userId = get().user?.id;
    set({ isDarkMode: nextIsDarkMode });

    if (!userId) return;

    try {
      await updateDoc(doc(db, 'users', userId), {
        'preferences.isDarkMode': nextIsDarkMode,
      });
    } catch (err) {
      console.warn('Theme changed locally but could not sync the account preference:', err);
    }
  },
  adminSelectedFarmerId: null,
  setAdminSelectedFarmerId: (id) => set({ adminSelectedFarmerId: id }),
  adminSelectedCustomerId: null,
  setAdminSelectedCustomerId: (id) => set({ adminSelectedCustomerId: id }),
  farmerFeatures: createDefaultFarmerFeatures(),
  toggleFarmerFeature: async (category) => {
    if (category === 'sensors') return toggleSensorFlag('enabled', set, get);
    set((state) => ({
      farmerFeatures: {
        ...state.farmerFeatures,
        [category]: {
          ...state.farmerFeatures[category],
          enabled: !state.farmerFeatures[category].enabled
        }
      }
    }));
    
    const userId = get().user?.id;
    if (userId) {
      try {
        await updateDoc(doc(db, 'users', userId), new FieldPath('preferences', 'farmerFeatures', category, 'enabled'), get().farmerFeatures[category].enabled);
      } catch (err) {
        console.error('Failed to sync farmer features:', err);
      }
    }
  },
  toggleFarmerSubFeature: async (category, feature) => {
    if (!Object.hasOwn(get().farmerFeatures[category], feature)) return;
    if (category === 'sensors') return toggleSensorFlag(feature as keyof SensorPreferences, set, get);
    set((state) => ({
      farmerFeatures: {
        ...state.farmerFeatures,
        [category]: {
          ...state.farmerFeatures[category],
          [feature]: !(state.farmerFeatures[category] as Record<string, boolean>)[feature]
        }
      }
    }));
    
    const userId = get().user?.id;
    if (userId) {
      try {
        await updateDoc(doc(db, 'users', userId), new FieldPath('preferences', 'farmerFeatures', category, feature),
          (get().farmerFeatures[category] as Record<string, boolean>)[feature]);
      } catch (err) {
        console.error('Failed to sync farmer features:', err);
      }
    }
  },
});
