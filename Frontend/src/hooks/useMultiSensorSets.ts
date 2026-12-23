import { useEffect, useMemo, useRef } from 'react';
import { useIsFocused } from 'expo-router';
import { useAccountWorkspace } from '../components/AccountWorkspace';
import { useWorkspaceDevices } from './useWorkspaceDevices';
import { useWorkspaceTelemetry } from './useWorkspaceTelemetry';
import useAppStore from '../store/useAppStore';
import { managedSetId } from '../store/deviceDirectory';
import { stopBluetooth, useBluetoothMode } from '../store/bluetoothMode';
import { bluetoothDashboard } from '../utils/bluetoothTelemetry';
import { getVisibleSensorKeys, alertEligible, freshness } from '../utils/telemetry';
import useEffectiveSensorData from './useEffectiveSensorData';
import { deviceCropTargetsAt } from '../utils/plantThresholds';
import {
  SensorSet,
  getEffectiveSetTelemetry,
  evaluateSetAlerts,
} from '../utils/sensorSets';

export function useMultiSensorSets(requestedDeviceId?: string) {
  const actor = useAppStore((state) => state.user?.id);
  const workspace = useAccountWorkspace();
  const focused = useIsFocused();
  const uid = workspace?.account.id ?? actor;
  const { directory, refresh, select } = useWorkspaceDevices(workspace, focused);
  const { uid: directoryUid, devices: ownedDevices, loading: directoryLoading, error: directoryError, activeDeviceId: savedDeviceId } = directory;
  const activeDeviceId = workspace && requestedDeviceId ? ownedDevices.find(device => device.deviceId === requestedDeviceId)?.deviceId : savedDeviceId;
  const directoryConfirmed = 'confirmed' in directory ? directory.confirmed : !directoryLoading && !directoryError;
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

  const ownPreferences = useAppStore((state) => state.farmerFeatures?.sensors);
  const sensorPreferences = workspace ? workspace.account.sensors : ownPreferences;
  const effectiveSensorData = useEffectiveSensorData();
  const link = useBluetoothMode();
  const bluetooth = useMemo(() => !workspace && uid === directoryUid
    ? bluetoothDashboard(link, uid, targetDevice) : null, [link, workspace, uid, directoryUid, targetDevice]);
  // 3.2.17 has no Wi-Fi flag. A fresh, authenticated reading collected after
  // an outage is the only evidence of recovery on that firmware.
  const offlineSession = useRef(0);
  const networkReading = effectiveSensorData.rawCurrent;
  useEffect(() => {
    if (!bluetooth || link.status?.wifi !== undefined) {
      offlineSession.current = 0;
      return;
    }
    if (!networkReading || networkReading.deviceId !== bluetooth.deviceId || effectiveSensorData.stale ||
        effectiveSensorData.isLastKnown || effectiveSensorData.isOffline) {
      offlineSession.current = link.startedAt;
      return;
    }
    if (offlineSession.current !== link.startedAt || useBluetoothMode.getState() !== link) return;
    const age = freshness(networkReading, networkReading.receivedAt).sampleAgeMs;
    if (networkReading.receivedAt - age > link.startedAt) void stopBluetooth();
  }, [bluetooth, link, networkReading, effectiveSensorData.stale, effectiveSensorData.isLastKnown, effectiveSensorData.isOffline]);
  const scopedTelemetry = useWorkspaceTelemetry(workspace, activeDeviceId, focused);
  const quality = scopedTelemetry.current ? freshness(scopedTelemetry.current) : null;
  const { deviceId, localError, cloudError, current, source, history: deviceHistory, loading, mode, switchingTo, error, stale, isOffline, isLastKnown } =
    workspace ? {
      deviceId: activeDeviceId, localError: null, cloudError: scopedTelemetry.error, current: scopedTelemetry.current,
      source: scopedTelemetry.current ? 'cloud' as const : 'unavailable' as const, history: scopedTelemetry.history,
      loading: scopedTelemetry.loading, mode: 'cloud' as const, switchingTo: null, error: scopedTelemetry.error,
      stale: quality?.stale ?? true, isOffline: !quality?.reachable, isLastKnown: Boolean(quality?.stale),
    } : bluetooth ? { ...bluetooth, mode: effectiveSensorData.mode } : effectiveSensorData;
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
    selectDevice: select,
    refresh: workspace ? refresh : effectiveSensorData.refresh,
  };
}
