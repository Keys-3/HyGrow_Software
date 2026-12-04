import { useState, useEffect, useMemo } from 'react';
import { Platform } from 'react-native';
import useSensorData from './useSensorData';
import {
  EMPTY_TELEMETRY,
  persistLastKnownTelemetry,
  loadLastKnownTelemetry,
  lastKnownTelemetryKey,
} from '../utils/fallbackTelemetry';
import { appendHistory, telemetryIsEarlier, type Telemetry, type HistoryPoint } from '../utils/telemetry';
import useAppStore from '../store/useAppStore';
import { managedSetId, useDeviceDirectory } from '../store/deviceDirectory';
import { hasMeasuredTelemetry, realMeasuredTelemetry } from '../utils/realTelemetry';
import { effectiveConnectionMode } from '../services/localIotService';
import { browserLanError } from '../services/ownedLocalWeb';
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
  mode: ConnectionMode;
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
  const activeDeviceId = useDeviceDirectory(state => state.uid === uid ? state.activeDeviceId : null);
  const activeDevice = useDeviceDirectory(state => state.devices.find(device => device.deviceId === activeDeviceId));
  const ownershipEpoch = activeDevice?.ownershipEpoch;
  const hardwareId = activeDevice?.hardwareId;
  const mode = useAppStore(state => effectiveConnectionMode(state.cloudFallback ? 'cloud' : state.connectionMode,
    Platform.OS, globalThis.location?.protocol, Boolean(activeDeviceId), Platform.OS === 'web' && !browserLanError()));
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
  } = useSensorData(activeDeviceId ? managedSetId(activeDeviceId) : null);

  const cacheOwner = uid && ownershipEpoch !== undefined ? uid + ':' + ownershipEpoch : uid;
  const cacheKey = cacheOwner && deviceId ? lastKnownTelemetryKey(cacheOwner, deviceId) : '';
  const rawCurrent = useMemo(() => uid && sensorCurrent?.deviceId === deviceId &&
    (!hardwareId || sensorCurrent.hardwareId === hardwareId) && (mode === 'auto' || sensorCurrent.source === mode)
    ? realMeasuredTelemetry(sensorCurrent) : null, [uid, sensorCurrent, deviceId, hardwareId, mode]);
  const deviceHistory = useMemo(() => uid && deviceId ? sensorHistory
    .filter(point => point.deviceId === deviceId && (!hardwareId || point.hardwareId === hardwareId))
    .map(realMeasuredTelemetry) : [], [uid, sensorHistory, deviceId, hardwareId]);
  const rawHistory = useMemo(() => mode === 'auto' ? deviceHistory : deviceHistory.filter(point => point.source === mode), [deviceHistory, mode]);
  const rawWeekly = useMemo(() => uid ? sensorWeekly.filter(point => point.deviceId === deviceId &&
    (!hardwareId || point.hardwareId === hardwareId) && (mode === 'auto' || point.source === mode) && hasMeasuredTelemetry(point))
    .map(realMeasuredTelemetry) : [], [uid, sensorWeekly, deviceId, hardwareId, mode]);
  const [cachedData, setCachedData] = useState<{
    key: string;
    telemetry: Telemetry | null;
    history: HistoryPoint[];
  } | null>(null);
  const cacheForDevice = cachedData?.key === cacheKey ? cachedData : null;
  const scopedCache = !hardwareId || cacheForDevice?.telemetry?.hardwareId === hardwareId ? cacheForDevice : null;
  const history = useMemo(() => {
    const saved = scopedCache?.history ?? [];
    const latest = deviceHistory.at(-1);
    if (!latest) return saved.map(realMeasuredTelemetry);
    if (latest.bootId !== scopedCache?.telemetry?.bootId && telemetryIsEarlier(latest, scopedCache?.telemetry)) {
      return saved.map(realMeasuredTelemetry);
    }
    const compatible = saved.filter(point => point.hardwareId === latest.hardwareId && point.bootId === latest.bootId);
    if (!compatible.length) return deviceHistory;
    return [...compatible.map(realMeasuredTelemetry), ...deviceHistory]
      .sort((a, b) => a.sampleSequence - b.sampleSequence)
      .reduce(appendHistory, [] as HistoryPoint[]);
  }, [deviceHistory, scopedCache]);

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
  }, [cacheOwner, cacheKey, deviceId]);

  // When live telemetry arrives, persist it for future offline sessions
  useEffect(() => {
    if (cacheOwner && cacheForDevice && cacheForDevice.telemetry !== rawCurrent && !stale && rawCurrent && hasMeasuredTelemetry(rawCurrent)
      && !telemetryIsEarlier(rawCurrent, history.at(-1))) {
      void persistLastKnownTelemetry(cacheOwner, rawCurrent, history);
      setCachedData({ key: cacheKey, telemetry: rawCurrent, history });
    }
  }, [cacheKey, cacheOwner, cacheForDevice, stale, rawCurrent, history]);

  const live = !stale ? rawCurrent : null;

  const lastKnown = history.findLast(hasMeasuredTelemetry) ?? scopedCache?.telemetry ?? rawCurrent;
  const cached = lastKnown && hasMeasuredTelemetry(lastKnown) ? realMeasuredTelemetry(lastKnown) : null;
  const liveDisplay = live && !telemetryIsEarlier(live, cached) ? live : null;
  const available = (mode !== 'local' && cloudAvailable) || (mode !== 'cloud' && localAvailable);

  return {
    deviceId,
    trustedHardwareId,
    localError,
    cloudError,
    current: liveDisplay || cached || EMPTY_TELEMETRY,
    history,
    weekly: rawWeekly,
    rawCurrent,
    rawHistory,
    rawWeekly,
    loading,
    mode,
    switchingTo,
    error,
    stale,
    isOffline: !available,
    isFallback: !liveDisplay,
    isLastKnown: !liveDisplay && Boolean(cached),
    source: live ? rawSource || live.source : cached ? 'last_known' : 'unavailable',
    refresh,
  };
}

