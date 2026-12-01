import { useState, useEffect, useMemo } from 'react';
import { Platform } from 'react-native';
import useSensorData from './useSensorData';
import {
  EMPTY_TELEMETRY,
  persistLastKnownTelemetry,
  loadLastKnownTelemetry,
  lastKnownTelemetryKey,
} from '../utils/fallbackTelemetry';
import type { Telemetry, HistoryPoint } from '../utils/telemetry';
import useAppStore from '../store/useAppStore';
import { managedSetId, useDeviceDirectory } from '../store/deviceDirectory';
import { hasMeasuredTelemetry, realMeasuredTelemetry } from '../utils/realTelemetry';
import { effectiveConnectionMode } from '../services/localIotService';
import type { ConnectionMode } from '../store/slices/sensorSlice';

export interface EffectiveSensorState {
  deviceId: string;
  trustedHardwareId: string;
  localError: string | null;
  cloudError: string | null;
  current: Telemetry;
  history: HistoryPoint[];
  weekly: HistoryPoint[];
  rawCurrent: Telemetry | null;
  rawHistory: HistoryPoint[];
  rawWeekly: HistoryPoint[];
  loading: boolean;
  switchingTo: ConnectionMode | null;
  error: string | null;
  stale: boolean;
  isOffline: boolean;
  isFallback: boolean;
  isLastKnown: boolean;
  source: 'local' | 'cloud' | 'last_known' | 'unavailable';
  refresh: () => void;
}

export default function useEffectiveSensorData(): EffectiveSensorState {
  const uid = useAppStore(state => state.user?.id);
  const activeDeviceId = useDeviceDirectory(state => state.activeDeviceId);
  const ownershipEpoch = useDeviceDirectory(state => state.devices.find(device => device.deviceId === state.activeDeviceId)?.ownershipEpoch);
  const mode = useAppStore(state => effectiveConnectionMode(state.connectionMode, Platform.OS, globalThis.location?.protocol, Boolean(activeDeviceId)));
  const {
    deviceId,
    cloudAvailable,
    localAvailable,
    trustedHardwareId,
    localError,
    cloudError,
    current: sensorCurrent,
    history: sensorHistory,
    weekly: sensorWeekly,
    loading,
    switchingTo,
    error,
    stale,
    source: rawSource,
    refresh,
  } = useSensorData(activeDeviceId ? managedSetId(activeDeviceId) : undefined);

  const cacheOwner = uid && ownershipEpoch !== undefined ? uid + ':' + ownershipEpoch : uid;
  const cacheKey = cacheOwner && deviceId ? lastKnownTelemetryKey(cacheOwner, deviceId) : '';
  const rawCurrent = useMemo(() => uid && sensorCurrent?.deviceId === deviceId && (mode === 'auto' || sensorCurrent.source === mode)
    ? realMeasuredTelemetry(sensorCurrent) : null, [uid, sensorCurrent, deviceId, mode]);
  const rawHistory = useMemo(() => uid ? sensorHistory.filter(point => point.deviceId === deviceId && (mode === 'auto' || point.source === mode)).map(realMeasuredTelemetry) : [], [uid, sensorHistory, deviceId, mode]);
  const rawWeekly = useMemo(() => uid ? sensorWeekly.filter(point => point.deviceId === deviceId && (mode === 'auto' || point.source === mode) && hasMeasuredTelemetry(point)).map(realMeasuredTelemetry) : [], [uid, sensorWeekly, deviceId, mode]);
  const [cachedData, setCachedData] = useState<{
    key: string;
    telemetry: Telemetry | null;
    history: HistoryPoint[];
  } | null>(null);

  // Load any previously persisted telemetry from AsyncStorage on mount
  useEffect(() => {
    if (!cacheOwner || !deviceId) return;
    let active = true;
    loadLastKnownTelemetry(cacheOwner, deviceId).then((loaded) => {
      if (active) setCachedData({ key: cacheKey, ...loaded });
    });
    return () => {
      active = false;
    };
  }, [cacheOwner, cacheKey, deviceId, rawCurrent]);

  // When live telemetry arrives, persist it for future offline sessions
  useEffect(() => {
    if (cacheOwner && !stale && rawCurrent && hasMeasuredTelemetry(rawCurrent)) {
      void persistLastKnownTelemetry(cacheOwner, rawCurrent, rawHistory);
    }
  }, [cacheOwner, stale, rawCurrent, rawHistory]);

  const live = !stale ? rawCurrent : null;

  const scopedCache = cachedData?.key === cacheKey ? cachedData : null;
  const lastKnown = rawCurrent && hasMeasuredTelemetry(rawCurrent) ? rawCurrent : scopedCache?.telemetry;
  const cached = lastKnown && (mode === 'auto' || lastKnown.source === mode) && hasMeasuredTelemetry(lastKnown)
    ? realMeasuredTelemetry(lastKnown) : null;
  const cachedHistory = useMemo(() => scopedCache?.history
    .filter(point => mode === 'auto' || point.source === mode)
    .map(realMeasuredTelemetry) || [], [mode, scopedCache]);
  const available = (mode !== 'local' && cloudAvailable) || (mode !== 'cloud' && localAvailable);

  return {
    deviceId,
    trustedHardwareId,
    localError,
    cloudError,
    current: live || cached || EMPTY_TELEMETRY,
    history: rawHistory.some(hasMeasuredTelemetry) ? rawHistory : cachedHistory,
    weekly: rawWeekly,
    rawCurrent,
    rawHistory,
    rawWeekly,
    loading,
    switchingTo,
    error,
    stale,
    isOffline: !available,
    isFallback: !live,
    isLastKnown: !live && Boolean(cached),
    source: live ? rawSource || live.source : cached ? 'last_known' : 'unavailable',
    refresh,
  };
}

