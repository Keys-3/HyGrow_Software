/** A shared dashboard stream and independent streams for fixed sensor sets. */
import { useEffect, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import { getCoolifySessionUid } from '../services/coolifyAccount';
import { fetchOwnedDeviceLatest } from '../services/ownedDevices';
import useAppStore from '../store/useAppStore';
import { managedSetId, parseManagedSetId, useDeviceDirectory } from '../store/deviceDirectory';
import { loadDeviceKey, readOwnedStatus } from '../services/deviceTransport';
import { browserLanError, discoverOwnedLanStatus } from '../services/ownedLocalWeb';
import { effectiveConnectionMode, fetchLocalStatus, getLocalTransportError, resolveLocalEndpoint } from '../services/localIotService';
import { resolveSensorDeviceId } from '../utils/deviceAssignment';
import type { ConnectionMode } from '../store/slices/sensorSlice';
import { appendHistory, freshness, mergeArchivedTelemetry, normalizeTelemetry, resolveMigratedDeviceId, selectTelemetry, telemetryIsEarlier, type ArchivedTelemetry } from '../utils/telemetry';
import type { HistoryPoint, Telemetry } from '../utils/telemetry';

type TelemetryState = { current: Telemetry | null; history: HistoryPoint[]; weekly: HistoryPoint[]; loading: boolean; error: string | null;
  stale: boolean; source: 'local' | 'cloud' | null; localAvailable: boolean; cloudAvailable: boolean; localError: string | null; cloudError: string | null; trustedHardwareId: string;
  switchingTo: ConnectionMode | null };

const currentDeviceOwner = () => (getCoolifySessionUid()) ?? undefined;
const RECOVERY_POLL_MS = 2_000;
const CLOUD_POLL_MS = 5_000;
const CLOUD_HISTORY_RETRY_MS = 60_000;
const SWITCH_TIMEOUT_MS = 15_000;

function getManagedDevice(sensorSetId?: string) {
  const deviceId = sensorSetId && parseManagedSetId(sensorSetId);
  if (!deviceId) return undefined;
  const directory = useDeviceDirectory.getState();
  return directory.uid === currentDeviceOwner() ? directory.devices.find(device => device.deviceId === deviceId) : undefined;
}

function createSensorStream(sensorSetId?: string) {
  const enrolledId = sensorSetId && parseManagedSetId(sensorSetId);
  const listeners = new Set<() => void>();
  let consumers = 0;
  let stop: (() => void) | null = null;
  let releaseTimer: ReturnType<typeof setTimeout> | null = null;
  let restart: (() => void) | null = null;
  let local: Telemetry | null = null;
  let cloud: Telemetry | null = null;
  let directRecoveryReads = 0;
  let mode: ConnectionMode = 'auto';
  let verifiedHardwareId = '';
  let trustedHardwareId = '';
  let history: HistoryPoint[] = [];
  const deviceReadings = new Map<string, { cloud: Telemetry | null; verifiedHardwareId: string; history: HistoryPoint[] }>();
  let cloudError: string | null = null;
  let localError: string | null = null;
  const pendingSources = new Set<'local' | 'cloud'>();
  let switchTimer: ReturnType<typeof setTimeout> | undefined;
  let state: TelemetryState = { current:null,history,weekly:history,loading:false,error:null,
    stale:true,source:null,localAvailable:false,cloudAvailable:false,localError,cloudError,trustedHardwareId,switchingTo:null };
  const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
  const getSnapshot = () => state;
  const message = (error: unknown) => error instanceof Error ? error.message : String(error);

  function getActiveDeviceId(): string {
    if (enrolledId) return getManagedDevice(sensorSetId)?.deviceId ?? '';
    return resolveSensorDeviceId(useAppStore.getState(), currentDeviceOwner(), sensorSetId);
  }

  function safeClearSensorData() {
    if (!sensorSetId) useAppStore.getState().clearSensorData();
  }

  let publishedState: TelemetryState | null = null;
  function publish(archived?: { sample: Telemetry; recent: ArchivedTelemetry[] }) {
    const now = Date.now();
    const deviceId = getActiveDeviceId();
    const last = history.at(-1);
    const preferredLocal = mode !== 'cloud' && !localError && local && !telemetryIsEarlier(local, last) ? local : null;
    const preferredCloud = mode !== 'local' && !cloudError && cloud && !telemetryIsEarlier(cloud, last) ? cloud : null;
    // Once a local link has failed, keep fresh Cloud readings during the first
    // successful probe. Never hold back Direct if Cloud is stale or unreachable.
    const keepCloud = mode === 'auto' && directRecoveryReads > 0 && preferredCloud &&
      !freshness(preferredCloud, now).stale && freshness(preferredCloud, now).reachable;
    let current = (keepCloud ? preferredCloud : selectTelemetry(preferredLocal, preferredCloud, now)) ??
      (mode === 'local' ? local : mode === 'cloud' ? cloud : selectTelemetry(local, cloud, now));
    // A delayed cloud copy of an older boot must not reopen the previous graph window.
    if (preferredLocal && current === preferredCloud && preferredCloud && preferredCloud.bootId !== preferredLocal.bootId &&
      telemetryIsEarlier(preferredCloud, preferredLocal) && !freshness(preferredLocal, now).stale) current = preferredLocal;
    const isFresh = (reading: Telemetry | null) => {
      if (!reading) return false;
      const state = freshness(reading, now);
      return state.reachable && !state.stale;
    };
    const localAvailable = isFresh(preferredLocal);
    const cloudAvailable = isFresh(preferredCloud);
    const reachable = current?.source === 'local' ? localAvailable : current?.source === 'cloud' && cloudAvailable;
    const stale = !reachable;
    if (current && current === archived?.sample) history = mergeArchivedTelemetry(history, archived.recent, current);
    if (current && reachable) history = appendHistory(history, current);
    if (reachable || !pendingSources.size) {
      pendingSources.clear();
      clearTimeout(switchTimer);
    }
    const switchingTo = pendingSources.size ? mode : null;
    const nextState: TelemetryState = {...state,current,history,weekly:history,stale,
      source:current?.source === 'local' || current?.source === 'cloud' ? current.source : null,
      localAvailable,cloudAvailable,localError,cloudError,trustedHardwareId,switchingTo,
      error: !deviceId ? (enrolledId ? 'Check this board in Manage devices.' : 'Pair a board in Manage devices to view its readings.') :
        deviceId.includes('/') ? 'Choose a valid device in Manage devices.' :
        stale ? [localError,cloudError].filter(Boolean).join(' · ') || (current ? 'The last sensor sample is stale.' : null) : null };
    if (publishedState && Object.keys(nextState).every((key) => nextState[key as keyof TelemetryState] === publishedState![key as keyof TelemetryState])) return;
    state = nextState;
    publishedState = nextState;
    if (!sensorSetId) {
      const store = useAppStore.getState();
      if (current && store.sensorData !== current) store.updateSensorData(current);
      else if (!current && store.sensorData) safeClearSensorData();
      if (store.isDeviceOnline !== reachable) store.setDeviceOnline(reachable);
    }
    listeners.forEach(listener => listener());
  }

  function start() {
    let disposed = false;
    let generation = 0;
    let localGeneration = 0;
    let foreground = AppState.currentState !== 'background' && AppState.currentState !== 'inactive';
    let cloudController: AbortController | null = null;
    let cloudRetry: ReturnType<typeof setTimeout> | null = null;
    let cloudFailures = 0;
    let lastArchiveRequest = -Infinity;
    let lastCloudPoll = -Infinity;
    let pollTimer: ReturnType<typeof setTimeout> | null = null;
    let ticker: ReturnType<typeof setInterval> | null = null;
    let controller: AbortController | null = null;
    let failures = 0;
    let identity = currentDeviceOwner() ?? null;
    let localUrl: string | null = null;
    let currentDeviceId = getActiveDeviceId();

    function settings() {
      const store = useAppStore.getState();
      if (identity && store.user?.id === identity) return store;
      return null;
    }

    let localBinding = settings()?.localDevice;
    const getMode = () => {
      const store = settings();
      return effectiveConnectionMode(store?.connectionMode, Platform.OS,
        globalThis.location?.protocol, Boolean(enrolledId), Platform.OS === 'web' && !browserLanError());
    };
    mode = getMode();
    let managed = getManagedDevice(sensorSetId);

    const needsCloudRecovery = () => state.stale && Boolean(managed && managed.deviceId === useDeviceDirectory.getState().activeDeviceId);
    const canReadCloud = () => mode !== 'local' && Boolean(identity) && Boolean(enrolledId);

    function pauseLocal() {
      localGeneration++;
      if (pollTimer) clearTimeout(pollTimer);
      pollTimer = null;
      controller?.abort();
      controller = null;
    }

    function pauseCloud() {
      generation++;
      lastArchiveRequest = lastCloudPoll = -Infinity;
      cloudController?.abort();
      cloudController = null;
      if (cloudRetry) clearTimeout(cloudRetry);
      cloudRetry = null;
    }

    function syncLocalPolicy() {
      const binding = localBinding && resolveMigratedDeviceId(localBinding.deviceId) === currentDeviceId ? localBinding : null;
      const previousHardwareId = trustedHardwareId;
      trustedHardwareId = identity
        ? managed?.hardwareId || verifiedHardwareId || binding?.hardwareId || ''
        : '';
      const address = binding?.ip;
      const platformError = getLocalTransportError(Platform.OS, globalThis.location?.protocol);
      let nextUrl: string | null = null;
      let policyError: string | null = null;

      if (managed && mode !== 'cloud') nextUrl = 'owned-device';
      else if (!enrolledId && mode !== 'cloud' && (address || mode === 'local')) {
        if (platformError) policyError = platformError;
        else if (!identity) policyError = 'Sign in to connect to the selected device.';
        else if (!address) policyError = 'Enter the device address in connection settings.';
        else if (!trustedHardwareId) policyError = 'Connect to Cloud once to verify this device before using Direct Wi-Fi.';
        else {
          try {
            nextUrl = resolveLocalEndpoint(address, Platform.OS, globalThis.location?.protocol).href;
          } catch (error) {
            policyError = message(error);
          }
        }
      }

      if (localUrl !== nextUrl || previousHardwareId !== trustedHardwareId) {
        pauseLocal();
        local = null;
        failures = 0;
        localError = null;
        localUrl = nextUrl;
      }
      if (!localUrl) localError = policyError;
      void poll();
    }

    async function poll() {
      if (!localUrl || controller || disposed || !foreground) return;
      if (pollTimer) clearTimeout(pollTimer);
      pollTimer = null;
      const requestGeneration = localGeneration;
      const abort = new AbortController();
      controller = abort;
      const isCurrent = () => !disposed && foreground && requestGeneration === localGeneration && currentDeviceOwner() === identity;
      const paired = Boolean(managed);
      let interval = RECOVERY_POLL_MS;
      try {
        let snapshot: Telemetry;
        if (paired && managed && identity) {
          const device = managed;
          const binding = localBinding?.deviceId === device.deviceId && localBinding.ownershipEpoch === device.ownershipEpoch
            ? localBinding : null;
          const lanKey = await loadDeviceKey(identity, device.deviceId, device.ownershipEpoch);
          if (!isCurrent()) return;
          if (!lanKey) throw new Error('Connect to the internet once to enable direct readings for this device.');
          const status = Platform.OS === 'web'
            ? (await discoverOwnedLanStatus(device, lanKey, abort.signal, { previousAddress: binding?.ip })).status
            : await readOwnedStatus(device.deviceId, device.ownershipEpoch, lanKey);
          snapshot = normalizeTelemetry(status, device.deviceId, 'local');
          if (device.hardwareId && snapshot.hardwareId !== device.hardwareId) throw new Error('Device identity could not be verified.');
        } else {
          ({ snapshot } = await fetchLocalStatus(localUrl, currentDeviceId, trustedHardwareId, abort.signal));
        }
        if (!isCurrent()) return;
        if (local?.bootId === snapshot.bootId && snapshot.sampleSequence < local.sampleSequence) {
          throw new Error('Received out-of-order telemetry.');
        }
        local = snapshot;
        localError = null;
        failures = 0;
        const fresh = !freshness(snapshot).stale;
        if (paired && mode === 'auto') {
          directRecoveryReads = fresh ? Math.max(0, directRecoveryReads - 1) : 2;
        }
        if ((!paired || fresh) && !directRecoveryReads) interval = Math.max(RECOVERY_POLL_MS, snapshot.readIntervalMs);
        state = { ...state, loading: false };
        publish();
      } catch (error) {
        if (!isCurrent()) return;
        localError = 'Local unavailable: ' + message(error);
        failures++;
        if (mode === 'auto' && paired) directRecoveryReads = 2;
        if (!paired || Platform.OS === 'web' || (mode === 'auto' && state.cloudAvailable)) {
          interval = Math.min(15_000, RECOVERY_POLL_MS * 2 ** Math.min(failures - 1, 3));
        }
        pendingSources.delete('local');
        state = { ...state, loading: false };
        publish();
        if (mode === 'auto' && !cloudFailures && cloudRetry && needsCloudRecovery()) {
          clearTimeout(cloudRetry);
          cloudRetry = null;
          void pollBackendTelemetry(generation, currentDeviceId);
        }
      } finally {
        if (controller === abort) {
          controller = null;
          if (localUrl && isCurrent()) pollTimer = setTimeout(poll, interval);
        }
      }
    }

    async function pollBackendTelemetry(subscriptionGeneration: number, deviceId: string) {
      const isCurrent = () => !disposed && subscriptionGeneration === generation && currentDeviceOwner() === identity;
      if (!isCurrent() || !foreground || mode === 'local' || cloudController) return;
      const request = new AbortController();
      cloudController = request;
      const now = Date.now();
      const includeRecent = now - lastArchiveRequest >= CLOUD_HISTORY_RETRY_MS &&
        (now - lastCloudPoll >= CLOUD_HISTORY_RETRY_MS || Boolean(cloud && freshness(cloud, now).stale));
      lastCloudPoll = now;
      if (includeRecent) lastArchiveRequest = now;
      let archived: { sample: Telemetry; recent: ArchivedTelemetry[] } | undefined;
      try {
        const { latest, serverTimeMs, recent } = await fetchOwnedDeviceLatest(deviceId, request.signal, includeRecent);
        if (!isCurrent()) return;
        if (latest && managed && latest.owner_uid === identity && latest.ownershipEpoch === managed.ownershipEpoch && latest.bootId) {
          const data = normalizeTelemetry(latest, deviceId, 'cloud', Date.now(), serverTimeMs);
          if (managed.hardwareId && data.hardwareId !== managed.hardwareId) throw new Error('Device identity could not be verified.');
          if (!cloud || cloud.bootId !== data.bootId || data.sampleSequence >= cloud.sampleSequence) cloud = data;
          if (recent?.length && cloud === data) archived = { sample: data, recent };
          verifiedHardwareId = data.hardwareId;
        } else {
          cloud = null;
        }
        cloudError = null;
        cloudFailures = 0;
      } catch (error) {
        if (!isCurrent()) return;
        cloudError = message(error);
        cloudFailures++;
        pendingSources.delete('cloud');
      } finally {
        if (cloudController === request) cloudController = null;
        if (isCurrent()) {
          state = { ...state, loading: false };
          publish(archived);
          const delay = cloudFailures > 0
            ? Math.min(30_000, CLOUD_POLL_MS * 2 ** Math.min(cloudFailures, 3))
            : needsCloudRecovery() ? RECOVERY_POLL_MS : CLOUD_POLL_MS;
          cloudRetry = setTimeout(() => {
            cloudRetry = null;
            void pollBackendTelemetry(subscriptionGeneration, deviceId);
          }, delay);
        }
      }
    }

    function subscribeCloud() {
      if (disposed || !canReadCloud()) return;
      const subscriptionGeneration = generation;
      const deviceId = currentDeviceId;
      void pollBackendTelemetry(subscriptionGeneration, deviceId);
    }

    function resume(switching = false) {
      if (disposed) return;
      directRecoveryReads = 0;
      pendingSources.clear();
      clearTimeout(switchTimer);
      pauseCloud();
      pauseLocal();
      if (!currentDeviceId || currentDeviceId.includes('/')) {
        localUrl = null;
        local = null;
        cloud = null;
        trustedHardwareId = '';
        state = { ...state, loading: false };
        publish();
        return;
      }
      syncLocalPolicy();
      cloudError = mode !== 'local' && !identity ? 'Sign in to read the selected device from Firestore.' : null;
      if (switching) {
        if (localUrl) pendingSources.add('local');
        if (canReadCloud()) pendingSources.add('cloud');
        if (pendingSources.size) switchTimer = setTimeout(() => {
          pendingSources.clear();
          state = { ...state, loading: false };
          publish();
        }, SWITCH_TIMEOUT_MS);
      }
      state = { ...state, loading: !local && !cloud && (!!localUrl || canReadCloud()) };
      publish();
      subscribeCloud();
    }

    function switchIdentity(next: string | null) {
      if (disposed) return;
      if (identity !== next) {
        deviceReadings.clear();
        identity = next;
        managed = getManagedDevice(sensorSetId);
        currentDeviceId = getActiveDeviceId();
        localBinding = settings()?.localDevice;
        mode = getMode();
        local = null;
        cloud = null;
        history = [];
        localError = null;
        verifiedHardwareId = '';
        resume();
      }
    }
    const authUnsubscribe = useAppStore.subscribe(() => switchIdentity(currentDeviceOwner() ?? null));

    const appSubscription = AppState.addEventListener('change', next => {
      const wasForeground = foreground;
      foreground = next === 'active';
      if (foreground) {
        publish();
        void poll();
        if (enrolledId && !wasForeground) subscribeCloud();
      } else {
        pauseLocal();
        if (enrolledId) pauseCloud();
      }
    });

    const directoryUnsubscribe = enrolledId ? useDeviceDirectory.subscribe(() => {
      const next = getManagedDevice(sensorSetId);
      if (next?.deviceId === managed?.deviceId && next?.ownershipEpoch === managed?.ownershipEpoch && next?.hardwareId === managed?.hardwareId) return;
      managed = next;
      currentDeviceId = getActiveDeviceId();
      verifiedHardwareId = '';
      local = null;
      cloud = null;
      history = [];
      localError = null;
      resume();
    }) : undefined;

    const storeUnsubscribe = useAppStore.subscribe(() => {
      if (disposed) return;
      const nextMode = getMode();
      const nextBinding = settings()?.localDevice;
      const nextDeviceId = getActiveDeviceId();
      if (nextDeviceId !== currentDeviceId || nextMode !== mode) {
        const switching = nextMode !== mode && nextDeviceId === currentDeviceId;
        if (nextDeviceId !== currentDeviceId) {
          deviceReadings.set(currentDeviceId, { cloud, verifiedHardwareId, history });
          const cached = deviceReadings.get(nextDeviceId);
          cloud = cached?.cloud ?? null;
          verifiedHardwareId = cached?.verifiedHardwareId ?? '';
          history = cached?.history ?? [];
          local = null;
        }
        currentDeviceId = nextDeviceId;
        mode = nextMode;
        localBinding = nextBinding;
        if (mode === 'local') cloud = null;
        if (mode === 'cloud') local = null;
        resume(switching);
      } else if (nextBinding !== localBinding) {
        localBinding = nextBinding;
        syncLocalPolicy();
        publish();
      }
    });

    restart = () => resume(Boolean(pendingSources.size));
    ticker = setInterval(() => {
      const wasStale = state.stale;
      publish();
      // A selected board may go stale while a slower healthy poll is pending.
      if (enrolledId && !wasStale && cloudRetry && !cloudFailures && needsCloudRecovery()) {
        clearTimeout(cloudRetry);
        cloudRetry = null;
        void pollBackendTelemetry(generation, currentDeviceId);
      }
    }, 1000);
    resume();
    return () => {
      disposed = true;
      pendingSources.clear();
      clearTimeout(switchTimer);
      deviceReadings.clear();
      pauseCloud();
      pauseLocal();
      if (ticker) clearInterval(ticker);
      authUnsubscribe();
      appSubscription.remove();
      storeUnsubscribe();
      directoryUnsubscribe?.();
      restart = null;
      local = null;
      cloud = null;
      history = [];
      localError = null;
      cloudError = null;
      verifiedHardwareId = '';
      trustedHardwareId = '';
      state = { ...state, loading: false };
      publish();
    };
  }
  const refresh = () => restart?.();
  return {
    subscribe, getSnapshot, refresh,
    retain() {
      if (releaseTimer) clearTimeout(releaseTimer);
      releaseTimer = null;
      consumers++;
      if (!stop) stop = start();
      return () => {
        consumers--;
        if (!consumers) releaseTimer = setTimeout(() => {
          releaseTimer = null;
          if (!consumers) { stop?.(); stop = null; }
        }, 1000);
      };
    },
  };
}

const dashboardStream = createSensorStream();
const inactiveStream = createSensorStream();
const scopedStreams = new Map<string, ReturnType<typeof createSensorStream>>();

// Re-discover the selected board without changing its owner's preference.
export function resumeDeviceAfterWifi(deviceId: string) {
  const directory = useDeviceDirectory.getState();
  const store = useAppStore.getState();
  if (!directory.uid || directory.uid !== currentDeviceOwner() || directory.uid !== store.user?.id ||
      directory.activeDeviceId !== deviceId || !directory.devices.some(device => device.deviceId === deviceId)) return;
  scopedStreams.get(managedSetId(deviceId))?.refresh();
}

export default function useSensorData(sensorSetId?: string | null) {
  let stream = sensorSetId === null ? inactiveStream : dashboardStream;
  if (sensorSetId) {
    stream = scopedStreams.get(sensorSetId) || createSensorStream(sensorSetId);
    scopedStreams.set(sensorSetId, stream);
  }
  const snapshot = useSyncExternalStore(stream.subscribe, stream.getSnapshot, stream.getSnapshot);
  useEffect(() => stream === inactiveStream ? undefined : stream.retain(), [stream]);
  const deviceId = sensorSetId === null ? '' : sensorSetId && parseManagedSetId(sensorSetId)
    ? getManagedDevice(sensorSetId)?.deviceId ?? ''
    : resolveSensorDeviceId(useAppStore.getState(), currentDeviceOwner(), sensorSetId);
  return { ...snapshot, deviceId, refresh: stream.refresh };
}
