import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { fetchOwnedDevicePresence } from '../services/ownedDevices';

type Report = { ownershipEpoch: number; deadline: number };

export function useOwnedDevicePresence(uid: string | null, enabled: boolean) {
  const [now, setNow] = useState(Date.now);
  const [snapshot, setSnapshot] = useState<{ uid: string; reports: Map<string, Report> }>();

  useEffect(() => {
    if (!uid || !enabled) return;
    let stopped = false;
    let controller: AbortController | undefined;
    const poll = async () => {
      if (stopped || controller || AppState.currentState === 'background' || AppState.currentState === 'inactive') return;
      const request = new AbortController();
      controller = request;
      const requestedAt = Date.now();
      try {
        const { devices } = await fetchOwnedDevicePresence(request.signal);
        if (stopped || request.signal.aborted) return;
        setSnapshot({ uid, reports: new Map(devices.map(device => [device.deviceId, {
          ownershipEpoch: device.ownershipEpoch,
          deadline: requestedAt + device.remainingMs,
        }])) });
        setNow(Date.now());
      } catch {
        // A failed API request cannot renew a previously verified device report.
      } finally {
        if (controller === request) controller = undefined;
      }
    };
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const interval = setInterval(() => { void poll(); }, 5_000);
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') controller?.abort();
      else { setNow(Date.now()); void poll(); }
    });
    void poll();
    return () => {
      stopped = true;
      controller?.abort();
      subscription.remove();
      clearInterval(interval);
      clearInterval(tick);
    };
  }, [uid, enabled]);

  return (deviceId: string, ownershipEpoch: number) => {
    const report = enabled && snapshot?.uid === uid ? snapshot.reports.get(deviceId) : undefined;
    if (!report || report.ownershipEpoch !== ownershipEpoch) return 'checking';
    return report.deadline > now ? 'online' : 'offline';
  };
}
