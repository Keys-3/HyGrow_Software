import { useState, useEffect, useMemo } from 'react';
import useSensorData from './useSensorData';
import {
  EMPTY_TELEMETRY,
  persistLastKnownTelemetry,
  loadLastKnownTelemetry,
  lastKnownTelemetryKey,
} from '../utils/fallbackTelemetry';
import type { Telemetry, HistoryPoint } from '../utils/telemetry';
import useAppStore from '../store/useAppStore';
import { hasMeasuredTelemetry, realMeasuredTelemetry } from '../utils/realTelemetry';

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
  const mode = useAppStore(state => state.connectionMode);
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
    error,
    stale,
    source: rawSource,
    refresh,
  } = useSensorData();

  const cacheKey = uid && deviceId ? lastKnownTelemetryKey(uid, deviceId) : '';
  const rawCurrent = useMemo(() => uid && sensorCurrent?.deviceId === deviceId && (mode === 'auto' || sensorCurrent.source === mode)
    ? realMeasuredTelemetry(sensorCurrent) : null, [uid, sensorCurrent, deviceId, mode]);
  const rawHistory = useMemo(() => uid ? sensorHistory.filter(point => point.deviceId === deviceId && (mode === 'auto' || point.source === mode) && hasMeasuredTelemetry(point)).map(realMeasuredTelemetry) : [], [uid, sensorHistory, deviceId, mode]);
  const rawWeekly = useMemo(() => uid ? sensorWeekly.filter(point => point.deviceId === deviceId && (mode === 'auto' || point.source === mode) && hasMeasuredTelemetry(point)).map(realMeasuredTelemetry) : [], [uid, sensorWeekly, deviceId, mode]);
  const [cachedData, setCachedData] = useState<{
    key: string;
    telemetry: Telemetry | null;
    history: HistoryPoint[];
  } | null>(null);

  // Load any previously persisted telemetry from AsyncStorage on mount
  useEffect(() => {
    if (!uid || !deviceId) return;
    let active = true;
    loadLastKnownTelemetry(uid, deviceId).then((loaded) => {
      if (active) setCachedData({ key: cacheKey, ...loaded });
    });
    return () => {
      active = false;
    };
  }, [uid, cacheKey, deviceId, rawCurrent]);

  // When live telemetry arrives, persist it for future offline sessions
  useEffect(() => {
    if (uid && !stale && rawCurrent && hasMeasuredTelemetry(rawCurrent)) {
      void persistLastKnownTelemetry(uid, rawCurrent, rawHistory);
    }
  }, [uid, stale, rawCurrent, rawHistory]);

  const live = !stale && rawCurrent && hasMeasuredTelemetry(rawCurrent) ? rawCurrent : null;

  const scopedCache = cachedData?.key === cacheKey ? cachedData : null;
  const lastKnown = rawCurrent && hasMeasuredTelemetry(rawCurrent) ? rawCurrent : scopedCache?.telemetry;
  const cached = lastKnown && (mode === 'auto' || lastKnown.source === mode) && hasMeasuredTelemetry(lastKnown)
    ? realMeasuredTelemetry(lastKnown) : null;
  const cachedHistory = useMemo(() => scopedCache?.history
    .filter(point => (mode === 'auto' || point.source === mode) && hasMeasuredTelemetry(point))
    .map(realMeasuredTelemetry) || [], [mode, scopedCache]);

  return {
    deviceId,
    trustedHardwareId,
    localError,
    cloudError,
    current: live || cached || EMPTY_TELEMETRY,
    history: rawHistory.length ? rawHistory : cachedHistory,
    weekly: rawWeekly,
    rawCurrent,
    rawHistory,
    rawWeekly,
    loading,
    error,
    stale,
    isOffline: !cloudAvailable && !localAvailable,
    isFallback: !live,
    isLastKnown: !live && Boolean(cached),
    source: live ? rawSource || live.source : cached ? 'last_known' : 'unavailable',
    refresh,
  };
}

