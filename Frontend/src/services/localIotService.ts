import { normalizeTelemetry } from '../utils/telemetry';
import type { ConnectionMode } from '../store/slices/sensorSlice';

export function parseLocalStatusUrl(address: string): URL {
  const input = address.trim();
  const url = new URL(input.includes('://') ? input : 'http://' + input);
  const octets = url.hostname.split('.').map(Number);
  const localIpv4 = octets.length === 4 && octets.every(Number.isInteger) && (
    octets[0] === 10 ||
    (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
    (octets[0] === 192 && octets[1] === 168) ||
    (octets[0] === 169 && octets[1] === 254)
  );
  const localName = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+local$/i.test(url.hostname);

  if (url.protocol !== 'http:' || !['/', '/status'].includes(url.pathname) || url.username || url.password ||
      url.search || url.hash || (!localIpv4 && !localName)) {
    throw new Error('Enter a private Wi-Fi IP address or .local hostname.');
  }
  url.pathname = '/status';
  return url;
}

export function getLocalTransportError(platform: string, protocol?: string) {
  if (platform === 'android') {
    return 'Pair the board in Manage Devices to use Direct Wi-Fi on Android.';
  }
  if (platform === 'web' && protocol !== 'http:') {
    return 'Use the native app for direct Wi-Fi. This site uses Firebase.';
  }
  return null;
}

export function effectiveConnectionMode(mode: ConnectionMode | undefined, platform: string, protocol?: string,
  managed = false, managedWebAvailable = false): ConnectionMode {
  return platform === 'web' && (managed ? !managedWebAvailable : protocol !== 'http:') ? 'cloud' : mode ?? 'auto';
}

export function resolveLocalEndpoint(address: string, platform: string, protocol?: string) {
  const unsupported = getLocalTransportError(platform, protocol);
  if (unsupported) throw new Error(unsupported);
  const endpoint = parseLocalStatusUrl(address);
  if (platform === 'ios' && !endpoint.hostname.endsWith('.local')) {
    throw new Error('Use the board’s .local hostname, or pair it in Manage Devices.');
  }
  return endpoint;
}

export async function fetchLocalStatus(endpoint: string, deviceId: string, hardwareId: string, signal?: AbortSignal) {
  if (!deviceId || !hardwareId) throw new Error('Verify the selected device before connecting over Wi-Fi.');
  const controller = new AbortController();
  if (signal?.aborted) throw new Error('Cancelled.');
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const startedAt = Date.now();

  try {
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error('Local telemetry request timed out after 2 seconds.'));
        controller.abort();
      }, 2000);
    });
    const request = (async () => {
      const response = await fetch(endpoint, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
      });
      if (!response.ok) throw new Error('Local telemetry HTTP ' + response.status + '.');
      if (response.redirected) throw new Error('The device address redirected to another endpoint.');
      return response.json();
    })();
    const raw = await Promise.race([request, deadline]);
    const now = Date.now();
    const snapshot = normalizeTelemetry(raw, deviceId, 'local', now);
    if (snapshot.hardwareId !== hardwareId) throw new Error('Local board identity does not match the selected device.');
    return { snapshot, latencyMs: now - startedAt };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}
