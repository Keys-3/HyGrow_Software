import { useCallback, useEffect, useRef, useState } from 'react';
import type { AccountWorkspace } from '../components/AccountWorkspace';
import { captureAuthSession } from '../services/authHeaders';
import { fetchOwnedDevices, type OwnedDevice } from '../services/ownedDevices';
import { refreshOwnedDevices, selectManagedDevice, useDeviceDirectory } from '../store/deviceDirectory';

type Directory = { uid: string; devices: OwnedDevice[]; activeDeviceId: string | null; loading: boolean; error: string | null };

export function useWorkspaceDevices(workspace: AccountWorkspace | null, focused: boolean) {
  const ownDirectory = useDeviceDirectory();
  const [scoped, setScoped] = useState<Directory | null>(null);
  const uid = workspace?.account.id;
  const revision = useRef(0);
  const selectionKey = workspace ? JSON.stringify([workspace.actorId, uid]) : '';
  const refresh = useCallback(async () => {
    if (!workspace || !uid) return;
    const current = captureAuthSession(workspace.actorId);
    const version = ++revision.current;
    const empty = { uid, devices: [], activeDeviceId: null, loading: true, error: null };
    if (!current()) {
      setScoped({ ...empty, loading: false, error: 'Sign in again to load this account’s devices.' });
      return;
    }
    setScoped(previous => previous?.uid === uid ? { ...previous, loading: true, error: null } : empty);
    try {
      const { devices } = await fetchOwnedDevices(workspace);
      if (current() && revision.current === version) {
        const preferred = workspace.deviceSelections?.get(selectionKey);
        setScoped({ ...empty, devices, loading: false,
          activeDeviceId: devices.find(device => device.deviceId === preferred)?.deviceId ?? devices[0]?.deviceId ?? null });
      }
    } catch (error) {
      if (current() && revision.current === version) setScoped(previous => ({ ...(previous?.uid === uid ? previous : empty), loading: false,
        error: error instanceof Error ? error.message : 'Could not load devices.' }));
    }
  }, [uid, workspace, selectionKey]);

  useEffect(() => { if (workspace && focused) void refresh(); return () => { revision.current++; }; }, [workspace, focused, refresh]);

  if (!workspace) return { directory: ownDirectory, refresh: refreshOwnedDevices, select: selectManagedDevice };
  return {
    directory: scoped?.uid === uid && scoped ? scoped : { uid, devices: [], activeDeviceId: null, loading: true, error: null },
    refresh,
    select: (id: string) => {
      if (scoped?.uid !== uid || !scoped?.devices.some(device => device.deviceId === id)) return;
      workspace.deviceSelections?.set(selectionKey, id);
      setScoped({ ...scoped, activeDeviceId: id });
    },
  };
}
