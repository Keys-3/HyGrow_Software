import { create } from 'zustand';
import { createAuthSlice, rememberAccountSettings, AuthSlice } from './slices/authSlice';
import { createSettingsSlice, SettingsSlice } from './slices/settingsSlice';
import { createSensorSlice, SensorSlice } from './slices/sensorSlice';
import { createAlertsSlice, AlertsSlice } from './slices/alertsSlice';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Combine slices into a single store type
export type StoreState = AuthSlice & SettingsSlice & SensorSlice & AlertsSlice;

const useAppStore = create<StoreState>()(
  persist(
    (...a) => {
      const sensor = createSensorSlice(...a);
      return {
        ...createAuthSlice(...a),
        ...createSettingsSlice(...a),
        ...sensor,
        ...createAlertsSlice(...a),
        clearSensorData: sensor.clearSensorData ?? (() => {
          (a[0] as any)({ sensorData: null, lastUpdated: null, isDeviceOnline: false });
        }),
      };
    },
    {
      name: 'hygrow-app-storage',
      storage: createJSONStorage(() => AsyncStorage),
      onRehydrateStorage: () => state => { void state?.syncPendingSensorFlags(); },
      merge: (persisted, current) => {
        const saved = persisted as Partial<StoreState> | undefined;
        // The old global selection and LAN endpoint carry no account identifier.
        return {
          ...current,
          accountSettingsByUid: saved?.accountSettingsByUid ?? current.accountSettingsByUid,
          pendingSensorFlagsByUid: saved?.pendingSensorFlagsByUid ?? current.pendingSensorFlagsByUid,
          ...(current.user && saved?.pendingSensorFlagsByUid?.[current.user.id] && { farmerFeatures: {
            ...current.farmerFeatures,
            sensors: { ...current.farmerFeatures.sensors, ...saved.pendingSensorFlagsByUid[current.user.id] },
          } }),
          isDarkMode: saved?.isDarkMode ?? current.isDarkMode,
          deviceIds: saved?.deviceIds ?? current.deviceIds,
          deviceIdsBySet: saved?.deviceIdsBySet ?? current.deviceIdsBySet,
        };
      },
      partialize: (state) => ({ 
        deviceIds: state.deviceIds,
        deviceIdsBySet: state.deviceIdsBySet,
        pendingSensorFlagsByUid: state.pendingSensorFlagsByUid,
        isDarkMode: state.isDarkMode,
        accountSettingsByUid: rememberAccountSettings(state),
      }),
    }
  )
);

export default useAppStore;
