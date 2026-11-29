/** A shared dashboard stream and independent streams for fixed sensor sets. */
import { doc, onSnapshot } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { useEffect, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import { auth, db } from '../../firebase';
import useAppStore from '../store/useAppStore';
import { fetchLocalStatus, getConfiguredHardwareId, getConfiguredLocalAddress, getLocalTransportError, resolveLocalEndpoint } from '../services/localIotService';
import type { ConnectionMode } from '../store/slices/sensorSlice';
import { appendHistory, freshness, normalizeTelemetry, resolveMigratedDeviceId, selectTelemetry } from '../utils/telemetry';
import type { HistoryPoint, Telemetry } from '../utils/telemetry';

type TelemetryState = { current: Telemetry | null; history: HistoryPoint[]; weekly: HistoryPoint[]; loading: boolean; error: string | null;
  stale: boolean; source: 'local' | 'cloud' | null; localAvailable: boolean; cloudAvailable: boolean; localError: string | null; cloudError: string | null; trustedHardwareId: string };

export function resolveSensorDeviceId(
  store: ReturnType<typeof useAppStore.getState>,
  uid: string | undefined,
  sensorSetId?: string,
): string {
  const user = uid && store.user?.id === uid ? store.user : undefined;
  if (user && store.sensorSets?.length === 0) return '';
  const setId = sensorSetId || (user ? store.activeSensorSetId : undefined) || 'set-main';
  const assigned = uid ? store.deviceIdsBySet?.[uid]?.[setId] : undefined;
  const cloudAssignment = user?.preferences?.deviceIdsBySet?.[setId];
  const savedSetDevice = user ? store.sensorSets?.find((set) => set.id === setId)?.deviceId : undefined;
  if (setId === 'set-main') {
    const candidate = (assigned || cloudAssignment || (uid && store.deviceIds?.[uid]) ||
      user?.preferences?.deviceId || process.env.EXPO_PUBLIC_DEVICE_ID ||
      (savedSetDevice !== 'esp32-farm-01' ? savedSetDevice : '') || '').trim();
    const configured = process.env.EXPO_PUBLIC_DEVICE_ID?.trim();
    return resolveMigratedDeviceId(configured && ['esp32-farm-001', 'esp32-farm-01'].includes(candidate) ? configured : candidate);
  }
  return resolveMigratedDeviceId((assigned || cloudAssignment || savedSetDevice || '').trim());
}

function createSensorStream(sensorSetId?: string) {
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
  let state: TelemetryState = { current:null,history,weekly:history,loading:false,error:null,
    stale:true,source:null,localAvailable:false,cloudAvailable:false,localError,cloudError,trustedHardwareId };
  const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
  const getSnapshot = () => state;
  const message = (error: unknown) => error instanceof Error ? error.message : String(error);

  function getActiveDeviceId(): string {
    return resolveSensorDeviceId(useAppStore.getState(), auth.currentUser?.uid, sensorSetId);
  }

  function safeClearSensorData() {
    if (!sensorSetId) useAppStore.getState().clearSensorData();
  }

  let publishedState: TelemetryState | null = null;
  function publish() {
    const now = Date.now();
    const deviceId = getActiveDeviceId();
    const preferredLocal = mode !== 'cloud' && !localError ? local : null;
    const preferredCloud = mode !== 'local' && !cloudError ? cloud : null;
    let current = selectTelemetry(preferredLocal, preferredCloud, now) ??
      (mode === 'local' ? local : mode === 'cloud' ? cloud : selectTelemetry(local, cloud, now));
    // A delayed cloud copy of an older boot must not reopen the previous graph window.
    if (preferredLocal && current === preferredCloud && preferredCloud && preferredCloud.bootId !== preferredLocal.bootId &&
      (preferredCloud.uploadedAt ?? 0) < preferredLocal.receivedAt && !freshness(preferredLocal, now).stale) current = preferredLocal;
    if (current) history = appendHistory(history,current);
    const localAvailable = !!preferredLocal && freshness(preferredLocal, now).reachable;
    const cloudAvailable = !!preferredCloud && freshness(preferredCloud, now).reachable;
    const reachable = current?.source === 'local' ? localAvailable : current?.source === 'cloud' && cloudAvailable;
    const stale = !current || !reachable || freshness(current, now).stale;
    const nextState = {...state,current,history,weekly:history,stale,source:current?.source ?? null,
      localAvailable,cloudAvailable,localError,cloudError,trustedHardwareId,
      error: !deviceId ? 'Configure a device in Settings or set EXPO_PUBLIC_DEVICE_ID to select a device.' :
        deviceId.includes('/') ? 'EXPO_PUBLIC_DEVICE_ID must be one Firestore document ID.' :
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
    let cloudRetry: ReturnType<typeof setTimeout> | null = null;
    let cloudFailures = 0;
    let pollTimer: ReturnType<typeof setTimeout> | null = null;
    let ticker: ReturnType<typeof setInterval> | null = null;
    let controller: AbortController | null = null;
    let failures = 0;
    let identity = auth.currentUser?.uid ?? null;
    let localUrl: string | null = null;
    let currentDeviceId = getActiveDeviceId();

    function settings() {
      const store = useAppStore.getState();
      if (identity && store.user?.id === identity) return store;
      return null;
    }

    let localBinding = settings()?.localDevice;
    mode = settings()?.connectionMode ?? 'auto';

    function pauseLocal() {
      localGeneration++;
      if (pollTimer) clearTimeout(pollTimer);
      pollTimer = null;
      controller?.abort();
    }

    function pauseCloud() {
      generation++;
      cloudUnsubscribe?.();
      cloudUnsubscribe = null;
      if (cloudRetry) clearTimeout(cloudRetry);
      cloudRetry = null;
    }

    function syncLocalPolicy() {
      const binding = localBinding && resolveMigratedDeviceId(localBinding.deviceId) === currentDeviceId ? localBinding : null;
      const previousHardwareId = trustedHardwareId;
      trustedHardwareId = identity
        ? verifiedHardwareId || binding?.hardwareId || getConfiguredHardwareId(currentDeviceId)
        : '';
      const address = binding?.hardwareId ? binding.ip : getConfiguredLocalAddress(currentDeviceId);
      const platformError = getLocalTransportError(Platform.OS, globalThis.location?.protocol);
      let nextUrl: string | null = null;
      let policyError: string | null = null;

      if (mode !== 'cloud' && (address || mode === 'local')) {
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
      const requestGeneration = localGeneration;
      const abort = new AbortController();
      controller = abort;
      let interval = 2000;
      try {
        const { snapshot } = await fetchLocalStatus(localUrl, currentDeviceId, trustedHardwareId, abort.signal);
        if (disposed || !foreground || requestGeneration !== localGeneration) return;
        if (local?.bootId === snapshot.bootId && snapshot.sampleSequence < local.sampleSequence) {
          throw new Error('Received out-of-order telemetry.');
        }
        local = snapshot;
        localError = null;
        failures = 0;
        interval = Math.max(2000, snapshot.readIntervalMs);
        state = { ...state, loading: false };
        publish();
      } catch (error) {
        if (disposed || !foreground || requestGeneration !== localGeneration) return;
        localError = 'Local unavailable: ' + message(error);
        failures++;
        interval = Math.min(15000, 2000 * 2 ** Math.min(failures - 1, 3));
        state = { ...state, loading: false };
        publish();
      } finally {
        if (controller === abort) controller = null;
        if (!disposed && foreground && localUrl) {
          pollTimer = setTimeout(poll, requestGeneration !== localGeneration ? 0 : interval);
        }
      }
    }

    function subscribeCloud() {
      if (disposed || mode === 'local' || !identity) return;
      const subscriptionGeneration = generation;
      const deviceId = currentDeviceId;
      cloudUnsubscribe = onSnapshot(doc(db, 'devices', deviceId), { includeMetadataChanges: true }, snapshot => {
        if (disposed || subscriptionGeneration !== generation || auth.currentUser?.uid !== identity) return;
        try {
          if (snapshot.metadata.hasPendingWrites) return;
          if (snapshot.metadata.fromCache) {
            if (!cloud) cloudError = 'Connect to the internet to verify cloud device access.';
            return;
          }
          if (!snapshot.exists()) {
            cloud = null;
            verifiedHardwareId = '';
            throw new Error('No readings were found for device ' + deviceId + '. Check the Firebase device ID in Settings.');
          }

          const data = normalizeTelemetry(snapshot.data(), deviceId, 'cloud', Date.now());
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
        } finally {
          // A current server response can verify a board, even if its sample is stale.
          // It cannot speed up an existing poll for an already verified board.
          const hardwareChanged = verifiedHardwareId !== trustedHardwareId && !!verifiedHardwareId;
          if (hardwareChanged || !localUrl) syncLocalPolicy();
          state = { ...state, loading: !!localUrl && !local && !cloud && !localError };
          publish();
        }
      }, error => {
        if (disposed || subscriptionGeneration !== generation || auth.currentUser?.uid !== identity) return;
        cloudError = 'Cloud telemetry: ' + error.message;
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

    function resume() {
      if (disposed) return;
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
      state = { ...state, loading: !local && !cloud && (!!localUrl || (mode !== 'local' && !!identity)) };
      publish();
      subscribeCloud();
    }

    const authUnsubscribe = onAuthStateChanged(auth, user => {
      if (disposed) return;
      const next = user?.uid ?? null;
      if (identity !== next) {
        deviceReadings.clear();
        identity = next;
        currentDeviceId = getActiveDeviceId();
        localBinding = settings()?.localDevice;
        mode = settings()?.connectionMode ?? 'auto';
        local = null;
        cloud = null;
        history = [];
        uploadIntervals = [];
        localError = null;
        verifiedHardwareId = '';
        resume();
      }
    });

    const appSubscription = AppState.addEventListener('change', next => {
      foreground = next === 'active';
      if (foreground) {
        publish();
        void poll();
      } else {
        pauseLocal();
      }
    });

    const storeUnsubscribe = useAppStore.subscribe(() => {
      if (disposed) return;
      const nextMode = settings()?.connectionMode ?? 'auto';
      const nextBinding = settings()?.localDevice;
      const nextDeviceId = getActiveDeviceId();
      if (nextDeviceId !== currentDeviceId || nextMode !== mode) {
        if (nextMode !== mode) {
          // History shown for a strict transport should contain only that transport.
          history = [];
          deviceReadings.clear();
        } else {
          deviceReadings.set(currentDeviceId, { cloud, verifiedHardwareId, history, uploadIntervals });
        }
        if (nextDeviceId !== currentDeviceId) {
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
        resume();
      } else if (nextBinding !== localBinding) {
        localBinding = nextBinding;
        syncLocalPolicy();
        publish();
      }
    });

    restart = resume;
    ticker = setInterval(publish, 1000);
    resume();
    return () => {
      disposed = true;
      deviceReadings.clear();
      pauseCloud();
      pauseLocal();
      if (ticker) clearInterval(ticker);
      authUnsubscribe();
      appSubscription.remove();
      storeUnsubscribe();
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
const scopedStreams = new Map<string, ReturnType<typeof createSensorStream>>();

export default function useSensorData(sensorSetId?: string) {
  let stream = dashboardStream;
  if (sensorSetId) {
    stream = scopedStreams.get(sensorSetId) || createSensorStream(sensorSetId);
    scopedStreams.set(sensorSetId, stream);
  }
  const snapshot = useSyncExternalStore(stream.subscribe, stream.getSnapshot, stream.getSnapshot);
  useEffect(() => stream.retain(), [stream]);
  const deviceId = resolveSensorDeviceId(useAppStore.getState(), auth.currentUser?.uid, sensorSetId);
  return { ...snapshot, deviceId, refresh: stream.refresh };
}
