import { usePlantTargets } from './usePlantTargets';
import { useMemo } from 'react';
import useAppStore from '../store/useAppStore';
import { managedSetId, parseManagedSetId, selectManagedDevice, useDeviceDirectory } from '../store/deviceDirectory';
import { getVisibleSensorKeys, alertEligible } from '../utils/telemetry';
import { isSensorEnabled } from '../utils/sensorPreferences';
import useEffectiveSensorData from './useEffectiveSensorData';
import {
  DEFAULT_SENSOR_SETS,
  SensorSet,
  SensorSetThresholds,
  SetAlert,
  getEffectiveSetTelemetry,
  evaluateSetAlerts,
} from '../utils/sensorSets';

export function useMultiSensorSets() {
  const legacySets = useAppStore((state) => state.sensorSets) || DEFAULT_SENSOR_SETS;
  const legacyActiveId = useAppStore((state) => state.activeSensorSetId) || 'set-main';
  const selectLegacySet = useAppStore((state) => state.setActiveSensorSetId);
  const ownedDevices = useDeviceDirectory(state => state.devices);
  const activeDeviceId = useDeviceDirectory(state => state.activeDeviceId);
  const activeDeviceTargets = ownedDevices.find(device => device.deviceId === activeDeviceId)?.activeTargets;
  const activeSensorSetId = activeDeviceId ? managedSetId(activeDeviceId) : legacyActiveId;
  const sensorSets = useMemo<SensorSet[]>(() => ownedDevices.length ? ownedDevices.map(device => ({
    id: managedSetId(device.deviceId),
    name: device.name,
    deviceId: device.deviceId,
    zone: device.name,
    crop: device.activeCrop || 'No active crop',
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
  const { deviceId, trustedHardwareId, localError, current, source, history: rawHistory, loading, error, refresh, stale, isOffline, isLastKnown } = effectiveSensorData;
  const baseCurrent = source === 'unavailable' ? null : current;

  // Active sensor set
  const configuredSet = useMemo(() => {
    return sensorSets.find((s) => s.id === activeSensorSetId) || sensorSets[0] || DEFAULT_SENSOR_SETS[0];
  }, [sensorSets, activeSensorSetId]);

  const plantTargets = usePlantTargets(configuredSet);
  const targetContext = useMemo(() => ownedDevices.length > 0
    ? { ...plantTargets, thresholds: activeDeviceTargets ?? {} }
    : plantTargets, [ownedDevices.length, plantTargets, activeDeviceTargets]);
  const activeSet = useMemo(() => ({ ...configuredSet, thresholds: targetContext.thresholds }), [configuredSet, targetContext]);

  // Calibrated/routed telemetry for the active set
  const activeTelemetry = useMemo(() => {
    return getEffectiveSetTelemetry(baseCurrent, activeSet);
  }, [baseCurrent, activeSet]);

  const history = useMemo(() => rawHistory.map((point) => ({
    ...point, ...getEffectiveSetTelemetry(point, activeSet),
  })), [rawHistory, activeSet]);
  const visibleSensorKeys = useMemo(() => getVisibleSensorKeys(activeTelemetry, sensorPreferences), [activeTelemetry, sensorPreferences]);

  // Set-specific alerts for the active set
  const activeSetAlerts = useMemo(() => {
    return isOffline || stale || (ownedDevices.length > 0 && !Object.keys(activeSet.thresholds).length) ? [] : evaluateSetAlerts(activeTelemetry, activeSet, undefined, targetContext).filter(alert =>
      isSensorEnabled(alert.sensorKey, sensorPreferences) && alertEligible(activeTelemetry, alert.sensorKey));
  }, [activeTelemetry, activeSet, isOffline, stale, sensorPreferences, targetContext, ownedDevices.length]);

  // Alert summary across all sets (to show alert status dots on inactive set pills)
  const allSetAlertSummaries = useMemo(() => {
    const map: Record<string, { count: number; hasCritical: boolean; alerts: SetAlert[] }> = {};
    sensorSets.forEach((set) => {
      const setTel = set.id === activeSet.id && !isOffline && !stale ? activeTelemetry : null;
      const alerts = setTel ? activeSetAlerts : [];
      map[set.id] = {
        count: alerts.length,
        hasCritical: alerts.some((a) => a.type === 'critical'),
        alerts,
      };
    });
    return map;
  }, [sensorSets, activeSet.id, activeTelemetry, isOffline, stale, activeSetAlerts]);

  return {
    sensorSets,
    usingManagedDevices: ownedDevices.length > 0,
    activeSensorSetId: activeSet.id,
    activeSet,
    targetContext,
    activeTelemetry,
    deviceId,
    trustedHardwareId,
    localError,
    visibleSensorKeys,
    history,
    activeSetAlerts,
    allSetAlertSummaries,
    rawHistory,
    loading,
    error,
    refresh,
    isOffline,
    stale,
    isLastKnown,
    setActiveSensorSetId,
    saveSensorSet,
    deleteSensorSet,
    updateSensorSetThresholds,
  };
}
