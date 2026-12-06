import { useMemo } from 'react';
import useAppStore from '../store/useAppStore';
import { managedSetId, selectManagedDevice, useDeviceDirectory } from '../store/deviceDirectory';
import { getVisibleSensorKeys, alertEligible } from '../utils/telemetry';
import useEffectiveSensorData from './useEffectiveSensorData';
import { deviceCropTargetsAt } from '../utils/plantThresholds';
import {
  SensorSet,
  getEffectiveSetTelemetry,
  evaluateSetAlerts,
} from '../utils/sensorSets';

export function useMultiSensorSets() {
  const uid = useAppStore((state) => state.user?.id);
  const directoryUid = useDeviceDirectory(state => state.uid);
  const ownedDevices = useDeviceDirectory(state => state.devices);
  const directoryLoading = useDeviceDirectory(state => state.loading);
  const directoryConfirmed = useDeviceDirectory(state => state.confirmed);
  const directoryError = useDeviceDirectory(state => state.error);
  const activeDeviceId = useDeviceDirectory(state => state.activeDeviceId);
  const targetDevice = ownedDevices.find(device => device.deviceId === activeDeviceId);
  const sensorSets = useMemo<SensorSet[]>(() => uid && directoryUid === uid ? ownedDevices.map(device => ({
    id: managedSetId(device.deviceId),
    name: device.name,
    deviceId: device.deviceId,
    crop: device.activeCrop || 'No active crop',
    activePlantId: device.activeCycleId ?? undefined,
    thresholds: device.activeTargets ?? {},
    ...(device.activeTargets && { thresholdPolicy: {
      mode: 'manual', dayStartHour: 6, nightStartHour: 18, timeZone: device.timeZone || 'Asia/Kolkata',
      day: device.activeTargets, night: device.activeNightTargets ?? device.activeTargets,
    } }),
  })) : [], [ownedDevices, directoryUid, uid]);

  const sensorPreferences = useAppStore((state) => state.farmerFeatures?.sensors);
  const effectiveSensorData = useEffectiveSensorData();
  const { deviceId, localError, cloudError, current, source, history: deviceHistory, loading, mode, switchingTo, error, stale, isOffline, isLastKnown } = effectiveSensorData;
  const baseCurrent = source === 'unavailable' ? null : current;

  // Active sensor set
  const activeSet = sensorSets.find((set) => set.deviceId === activeDeviceId);

  const sampleTime = Date.parse(baseCurrent?.lastSensorTimestamp ?? '');
  const targetContext = useMemo(() => deviceCropTargetsAt({
    crop: targetDevice?.activeCrop ?? undefined, timeZone: targetDevice?.timeZone,
    targets: targetDevice?.activeTargets, nightTargets: targetDevice?.activeNightTargets,
  }, Number.isFinite(sampleTime) ? new Date(sampleTime) : new Date()), [targetDevice, sampleTime]);

  // Calibrated/routed telemetry for the active set
  const activeTelemetry = useMemo(() => {
    return activeSet ? getEffectiveSetTelemetry(baseCurrent, activeSet) : null;
  }, [baseCurrent, activeSet]);

  const history = useMemo(() => activeSet ? deviceHistory.map((point) => ({
    ...point, ...getEffectiveSetTelemetry(point, activeSet),
  })) : [], [deviceHistory, activeSet]);
  const visibleSensorKeys = useMemo(() => activeSet ? getVisibleSensorKeys(activeTelemetry, sensorPreferences) : [], [activeSet, activeTelemetry, sensorPreferences]);
  const measuredAlertKeys = useMemo(() => activeSet && !isOffline && !stale && !isLastKnown
    ? visibleSensorKeys.filter(key => alertEligible(activeTelemetry, key) && Boolean(targetContext.thresholds[key]))
    : [], [activeSet, activeTelemetry, isOffline, stale, isLastKnown, visibleSensorKeys, targetContext]);

  // Set-specific alerts for the active set
  const activeSetAlerts = useMemo(() => {
    return !activeSet || !measuredAlertKeys.length ? [] : evaluateSetAlerts(activeTelemetry, activeSet, undefined, targetContext)
      .filter(alert => measuredAlertKeys.includes(alert.sensorKey));
  }, [activeTelemetry, activeSet, measuredAlertKeys, targetContext]);

  return {
    sensorSets,
    source,
    activeSet,
    targetContext,
    activeTelemetry,
    deviceId,
    localError,
    cloudError,
    visibleSensorKeys,
    history,
    activeSetAlerts,
    measuredAlertKeys,
    loading: activeSet ? loading : directoryLoading || Boolean(uid && (directoryUid !== uid || (!directoryConfirmed && !directoryError))),
    deviceDirectoryConfirmed: Boolean(uid && directoryUid === uid && directoryConfirmed),
    deviceDirectoryError: directoryUid === uid ? directoryError : null,
    mode,
    switchingTo: activeSet ? switchingTo : null,
    error: activeSet ? error : null,
    isOffline,
    stale,
    isLastKnown: Boolean(activeSet && isLastKnown),
    selectDevice: selectManagedDevice,
    refresh: effectiveSensorData.refresh,
  };
}
