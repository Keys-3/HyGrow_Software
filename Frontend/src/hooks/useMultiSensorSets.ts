import { usePlantTargets } from './usePlantTargets';
import { useMemo } from 'react';
import useAppStore from '../store/useAppStore';
import { managedSetId, parseManagedSetId, selectManagedDevice, useDeviceDirectory } from '../store/deviceDirectory';
import { getVisibleSensorKeys, alertEligible } from '../utils/telemetry';
import useEffectiveSensorData from './useEffectiveSensorData';
import {
  SensorSet,
  SetAlert,
  getEffectiveSetTelemetry,
  evaluateSetAlerts,
} from '../utils/sensorSets';

export function useMultiSensorSets() {
  const legacySets = useAppStore((state) => state.sensorSets);
  const legacyActiveId = useAppStore((state) => state.activeSensorSetId);
  const selectLegacySet = useAppStore((state) => state.setActiveSensorSetId);
  const ownedDevices = useDeviceDirectory(state => state.devices);
  const directoryLoading = useDeviceDirectory(state => state.loading);
  const activeDeviceId = useDeviceDirectory(state => state.activeDeviceId);
  const activeDeviceTargets = ownedDevices.find(device => device.deviceId === activeDeviceId)?.activeTargets;
  const activeSensorSetId = activeDeviceId ? managedSetId(activeDeviceId) : legacyActiveId;
  const sensorSets = useMemo<SensorSet[]>(() => ownedDevices.length ? ownedDevices.map(device => ({
    id: managedSetId(device.deviceId),
    name: device.name,
    deviceId: device.deviceId,
    crop: device.activeCrop || 'No active crop',
    activePlantId: device.activeCycleId ?? undefined,
    thresholds: device.activeTargets ?? {},
    ...(device.activeTargets && { thresholdPolicy: {
      mode: 'manual', dayStartHour: 6, nightStartHour: 18, timeZone: device.timeZone || 'Asia/Kolkata',
      day: device.activeTargets, night: device.activeTargets,
    } }),
  })) : legacySets, [ownedDevices, legacySets]);
  function setActiveSensorSetId(id: string) {
    const deviceId = parseManagedSetId(id);
    if (deviceId) selectManagedDevice(deviceId);
    else selectLegacySet(id);
  }
  const saveSensorSet = useAppStore((state) => state.saveSensorSet);
  const deleteSensorSet = useAppStore((state) => state.deleteSensorSet);
  const updateSensorSetThresholds = useAppStore((state) => state.updateSensorSetThresholds);

  const sensorPreferences = useAppStore((state) => state.farmerFeatures?.sensors);
  const effectiveSensorData = useEffectiveSensorData();
  const { deviceId, trustedHardwareId, localError, cloudError, current, source, history: rawHistory, loading, switchingTo, error, refresh, stale, isOffline, isLastKnown } = effectiveSensorData;
  const baseCurrent = source === 'unavailable' ? null : current;

  // Active sensor set
  const configuredSet = sensorSets.find((set) => set.id === activeSensorSetId) ?? sensorSets[0];

  const plantTargets = usePlantTargets(configuredSet);
  const targetContext = useMemo(() => !configuredSet || ownedDevices.length > 0
    ? { ...plantTargets, thresholds: activeDeviceTargets ?? {} }
    : plantTargets, [configuredSet, ownedDevices.length, plantTargets, activeDeviceTargets]);
  const activeSet = useMemo(() => configuredSet && { ...configuredSet, thresholds: targetContext.thresholds }, [configuredSet, targetContext]);

  // Calibrated/routed telemetry for the active set
  const activeTelemetry = useMemo(() => {
    return activeSet ? getEffectiveSetTelemetry(baseCurrent, activeSet) : null;
  }, [baseCurrent, activeSet]);

  const history = useMemo(() => activeSet ? rawHistory.map((point) => ({
    ...point, ...getEffectiveSetTelemetry(point, activeSet),
  })) : [], [rawHistory, activeSet]);
  const visibleSensorKeys = useMemo(() => activeSet ? getVisibleSensorKeys(activeTelemetry, sensorPreferences) : [], [activeSet, activeTelemetry, sensorPreferences]);
  const measuredAlertKeys = useMemo(() => activeSet && !isOffline && !stale && !isLastKnown && Object.keys(activeSet.thresholds).length
    ? visibleSensorKeys.filter(key => alertEligible(activeTelemetry, key) && (!ownedDevices.length || Boolean(activeSet.thresholds[key])))
    : [], [activeSet, activeTelemetry, isOffline, stale, isLastKnown, visibleSensorKeys, ownedDevices.length]);

  // Set-specific alerts for the active set
  const activeSetAlerts = useMemo(() => {
    return !activeSet || !measuredAlertKeys.length ? [] : evaluateSetAlerts(activeTelemetry, activeSet, undefined, targetContext)
      .filter(alert => measuredAlertKeys.includes(alert.sensorKey));
  }, [activeTelemetry, activeSet, measuredAlertKeys, targetContext]);

  // Alert summary across all sets (to show alert status dots on inactive set pills)
  const allSetAlertSummaries = useMemo(() => {
    const map: Record<string, { count: number; hasCritical: boolean; alerts: SetAlert[] }> = {};
    sensorSets.forEach((set) => {
      const setTel = set.id === activeSet?.id && !isOffline && !stale ? activeTelemetry : null;
      const alerts = setTel ? activeSetAlerts : [];
      map[set.id] = {
        count: alerts.length,
        hasCritical: alerts.some((a) => a.type === 'critical'),
        alerts,
      };
    });
    return map;
  }, [sensorSets, activeSet?.id, activeTelemetry, isOffline, stale, activeSetAlerts]);

  return {
    sensorSets,
    usingManagedDevices: ownedDevices.length > 0,
    activeSensorSetId: activeSet?.id ?? '',
    activeSet,
    targetContext,
    activeTelemetry,
    deviceId,
    trustedHardwareId,
    localError,
    cloudError,
    visibleSensorKeys,
    history,
    activeSetAlerts,
    measuredAlertKeys,
    allSetAlertSummaries,
    rawHistory,
    loading: activeSet ? loading : directoryLoading,
    switchingTo: activeSet ? switchingTo : null,
    error: activeSet ? error : null,
    refresh,
    isOffline,
    stale,
    isLastKnown: Boolean(activeSet && isLastKnown),
    setActiveSensorSetId,
    saveSensorSet,
    deleteSensorSet,
    updateSensorSetThresholds,
  };
}
