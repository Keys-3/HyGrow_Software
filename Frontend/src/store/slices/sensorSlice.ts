import type { StateCreator } from 'zustand';
import type { Telemetry } from '../../utils/telemetry';

export type SensorData = Telemetry | {
  deviceId: string;
  temperature: number | null;
  humidity: number | null;
  ph: number | null;
  tds?: number | null;
  waterLevel: number | null;
  lightIntensity: number | null;
  vpd: number | null;
  waterTemp: number | null;
  co2?: number | null;
  pumpStatus: boolean | null;
  autoMode: boolean | null;
  lastSensorTimestamp: string | null;
  [key: string]: any;
};

export type ConnectionMode = 'auto' | 'cloud' | 'local';

export interface LocalDeviceInfo {
  ip: string;
  deviceId: string;
  hardwareId?: string;
  ownershipEpoch?: number;
  lastSeen: string;
  isReachable: boolean;
  latencyMs?: number;
}

export interface SensorSlice {
  sensorData: SensorData | null;
  lastUpdated: string | null;
  isDeviceOnline: boolean;
  connectionMode: ConnectionMode;
  cloudFallback: boolean;
  localDevice: LocalDeviceInfo | null;
  updateSensorData: (data: SensorData) => void;
  clearSensorData: () => void;
  setDeviceOnline: (online: boolean) => void;
  setConnectionMode: (mode: ConnectionMode) => void;
  fallbackToCloud: () => void;
  setLocalDevice: (device: LocalDeviceInfo | null) => void;
}

export const createSensorSlice: StateCreator<SensorSlice> = (set) => ({
  sensorData: null,
  lastUpdated: null,
  isDeviceOnline: false,
  connectionMode: 'auto',
  cloudFallback: false,
  localDevice: null,

  updateSensorData: (data) =>
    set({
      sensorData: data,
      lastUpdated: data.lastSensorTimestamp || new Date().toISOString(),
    }),

  clearSensorData: () =>
    set({
      sensorData: null,
      lastUpdated: null,
      isDeviceOnline: false,
    }),

  setDeviceOnline: (online) =>
    set({
      isDeviceOnline: online,
    }),

  setConnectionMode: (mode) =>
    set({
      connectionMode: mode,
      cloudFallback: false,
    }),

  fallbackToCloud: () => set(state => state.connectionMode === 'cloud' || state.cloudFallback ? state : { cloudFallback: true }),

  setLocalDevice: (device) =>
    set({
      localDevice: device,
    }),
});
