/** A shared dashboard stream and independent streams for fixed sensor sets. */
import { doc, onSnapshot } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { useEffect, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import { auth, db } from '../../firebase';
import { getCoolifySessionUid, usesCoolifyAccounts } from '../services/coolifyAccount';
import { fetchOwnedDeviceLatest } from '../services/ownedDevices';
import useAppStore from '../store/useAppStore';
import { parseManagedSetId, useDeviceDirectory } from '../store/deviceDirectory';
import { loadDeviceKey, readOwnedStatus } from '../services/deviceTransport';
import { browserLanError } from '../services/ownedLocalWeb';
import { effectiveConnectionMode, fetchLocalStatus, getConfiguredHardwareId, getConfiguredLocalAddress, getLocalTransportError, resolveLocalEndpoint } from '../services/localIotService';
import { resolveSensorDeviceId } from '../utils/deviceAssignment';
import type { ConnectionMode } from '../store/slices/sensorSlice';
import { appendHistory, freshness, mergeArchivedTelemetry, normalizeTelemetry, resolveMigratedDeviceId, selectTelemetry, telemetryIsEarlier, type ArchivedTelemetry } from '../utils/telemetry';
import type { HistoryPoint, Telemetry } from '../utils/telemetry';

type TelemetryState = { current: Telemetry | null; history: HistoryPoint[]; weekly: HistoryPoint[]; loading: boolean; error: string | null;
  stale: boolean; source: 'local' | 'cloud' | null; localAvailable: boolean; cloudAvailable: boolean; localError: string | null; cloudError: string | null; trustedHardwareId: string;
  switchingTo: ConnectionMode | null };

const currentDeviceOwner = () => (usesCoolifyAccounts ? getCoolifySessionUid() : auth?.currentUser?.uid) ?? undefined;
const RECOVERY_POLL_MS = 2_000;
const CLOUD_POLL_MS = 5_000;
const CLOUD_HISTORY_RETRY_MS = 60_000;
const SWITCH_TIMEOUT_MS = 15_000;
const LOCAL_UNREACHABLE = new Set([
  'device_not_found', 'wifi_unavailable', 'lan_unavailable', 'lan_unreachable',
  'lan_denied', 'lan_bonjour_unavailable', 'lan_discovery_failed', 'lan_request_failed',
]);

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
  let mode: ConnectionMode = 'auto';
  let verifiedHardwareId = '';
  let trustedHardwareId = '';
  let uploadIntervals: number[] = [];
  let history: HistoryPoint[] = [];
  const deviceReadings = new Map<string, { cloud: Telemetry | null; verifiedHardwareId: string; history: HistoryPoint[]; uploadIntervals: number[] }>();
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
    let current = selectTelemetry(preferredLocal, preferredCloud, now) ??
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
    const nextState = {...state,current,history,weekly:history,stale,source:current?.source ?? null,
      localAvailable,cloudAvailable,localError,cloudError,trustedHardwareId,switchingTo,
      error: !deviceId ? (enrolledId ? 'Check this board in Manage devices.' : 'Assign a Firebase device ID to this sensor set in Settings.') :
        deviceId.includes('/') ? 'Enter one Firebase device ID in Settings.' :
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
    let cloudUnsubscribe: (() => void) | null = null;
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
      return effectiveConnectionMode(store?.cloudFallback ? 'cloud' : store?.connectionMode, Platform.OS,
        globalThis.location?.protocol, Boolean(enrolledId), Platform.OS === 'web' && !browserLanError());
    };
    mode = getMode();
    let managed = getManagedDevice(sensorSetId);

    const needsCloudRecovery = () => state.stale && Boolean(managed && managed.deviceId === useDeviceDirectory.getState().activeDeviceId);
    const canReadCloud = () => mode !== 'local' && Boolean(identity) && Boolean(enrolledId || !usesCoolifyAccounts);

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
      cloudUnsubscribe?.();
      cloudUnsubscribe = null;
      if (cloudRetry) clearTimeout(cloudRetry);
      cloudRetry = null;
    }

    function syncLocalPolicy() {
      const binding = localBinding && resolveMigratedDeviceId(localBinding.deviceId) === currentDeviceId ? localBinding : null;
      const previousHardwareId = trustedHardwareId;
      trustedHardwareId = identity
        ? managed?.hardwareId || verifiedHardwareId || binding?.hardwareId || getConfiguredHardwareId(currentDeviceId)
        : '';
      const address = binding?.hardwareId ? binding.ip : getConfiguredLocalAddress(currentDeviceId);
      const platformError = getLocalTransportError(Platform.OS, globalThis.location?.protocol);
      let nextUrl: string | null = null;
      let policyError: string | null = null;

      if (managed && mode !== 'cloud') {
        if (Platform.OS !== 'web') nextUrl = 'owned-device';
        else if (binding?.ownershipEpoch === managed.ownershipEpoch && binding.isReachable) nextUrl = binding.ip;
        else if (mode === 'local') policyError = 'Connect to this board in Reading source to use Direct.';
      } else if (!enrolledId && mode !== 'cloud' && (address || mode === 'local')) {
        if (platformError) policyError = platformError;
        else if (!identity) policyError = 'Sign in to connect to the selected device.';
        else if (!address) policyError = 'Enter the device address in connection settings.';
        else if (!trustedHardwareId) policyError = 'Use Firebase to verify the selected device before connecting over Wi-Fi.';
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
          const lanKey = await loadDeviceKey(identity, device.deviceId, device.ownershipEpoch);
          if (!isCurrent()) return;
          if (!lanKey) throw new Error('Connect to the internet once to enable direct readings for this device.');
          const status = Platform.OS === 'web'
            ? await readOwnedStatus(device.deviceId, device.ownershipEpoch, lanKey, localUrl, abort.signal)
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
        if (!paired || !freshness(snapshot).stale) interval = Math.max(RECOVERY_POLL_MS, snapshot.readIntervalMs);
        state = { ...state, loading: false };
        publish();
      } catch (error) {
        if (!isCurrent()) return;
        const code = (error as { code?: string } | null)?.code;
        if (paired && code && LOCAL_UNREACHABLE.has(code) && currentDeviceId === useDeviceDirectory.getState().activeDeviceId) {
          settings()?.fallbackToCloud();
          return;
        }
        localError = 'Local unavailable: ' + message(error);
        failures++;
        if (!paired) interval = Math.min(15_000, RECOVERY_POLL_MS * 2 ** Math.min(failures - 1, 3));
        pendingSources.delete('local');
        state = { ...state, loading: false };
        publish();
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
      const includeRecent = usesCoolifyAccounts && now - lastArchiveRequest >= CLOUD_HISTORY_RETRY_MS &&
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
      if (enrolledId) {
        void pollBackendTelemetry(subscriptionGeneration, deviceId);
        return;
      }
      cloudUnsubscribe = onSnapshot(doc(db, 'devices', deviceId), { includeMetadataChanges: true }, snapshot => {
        if (disposed || subscriptionGeneration !== generation || currentDeviceOwner() !== identity) return;
        if (snapshot.metadata.hasPendingWrites) return;
        if (snapshot.metadata.fromCache) {
          if (!cloud) cloudError = 'Connect to the internet to verify cloud device access.';
          return;
        }
        try {
          if (!snapshot.exists()) {
            cloud = null;
            verifiedHardwareId = '';
            throw new Error('No readings were found for device ' + deviceId + '. Check the Firebase device ID in Settings.');
          }

          const raw = snapshot.data();
          const data = normalizeTelemetry(raw, deviceId, 'cloud', Date.now());
          if (cloud?.bootId !== data.bootId || cloud?.hardwareId !== data.hardwareId) uploadIntervals = [];
          if (cloud?.bootId === data.bootId && cloud.hardwareId === data.hardwareId) {
            if (data.sampleSequence < cloud.sampleSequence) throw new Error('Received out-of-order telemetry.');
            if (cloud.uploadedAt && data.uploadedAt) {
              const gap = data.uploadedAt - cloud.uploadedAt;
              if (gap > 0 && gap <= 300_000) uploadIntervals = [...uploadIntervals, gap].slice(-5);
            }
          }
          const sortedIntervals = [...uploadIntervals].sort((first, second) => first - second);
          data.uploadIntervalMs ??= sortedIntervals[Math.floor((sortedIntervals.length - 1) / 2)];
          cloud = data;
          verifiedHardwareId = data.hardwareId;
          cloudError = null;
          cloudFailures = 0;
        } catch (error) {
          cloudError = 'Cloud telemetry: ' + message(error);
          pendingSources.delete('cloud');
        } finally {
          // A current server response can verify a board, even if its sample is stale.
          // It cannot speed up an existing poll for an already verified board.
          const hardwareChanged = verifiedHardwareId !== trustedHardwareId && !!verifiedHardwareId;
          if (hardwareChanged || !localUrl) syncLocalPolicy();
          state = { ...state, loading: !!localUrl && !local && !cloud && !localError };
          publish();
        }
      }, error => {
        if (disposed || subscriptionGeneration !== generation || currentDeviceOwner() !== identity) return;
        cloudError = 'Cloud telemetry: ' + error.message;
        pendingSources.delete('cloud');
        state = { ...state, loading: false };
        publish();
        cloudUnsubscribe?.();
        cloudUnsubscribe = null;
        const delay = Math.min(30_000, 1_000 * 2 ** Math.min(cloudFailures++, 5));
        cloudRetry = setTimeout(() => {
          cloudRetry = null;
          if (!disposed && subscriptionGeneration === generation) subscribeCloud();
        }, delay);
      });
    }

    function resume(switching = false) {
      if (disposed) return;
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
        uploadIntervals = [];
        localError = null;
        verifiedHardwareId = '';
        resume();
      }
    }
    const authUnsubscribe = usesCoolifyAccounts
      ? useAppStore.subscribe(() => switchIdentity(currentDeviceOwner() ?? null))
      : onAuthStateChanged(auth, user => switchIdentity(user?.uid ?? null));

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
      uploadIntervals = [];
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
          deviceReadings.set(currentDeviceId, { cloud, verifiedHardwareId, history, uploadIntervals });
          const cached = deviceReadings.get(nextDeviceId);
          cloud = cached?.cloud ?? null;
          verifiedHardwareId = cached?.verifiedHardwareId ?? '';
          history = cached?.history ?? [];
          uploadIntervals = cached?.uploadIntervals ?? [];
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
      uploadIntervals = [];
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
