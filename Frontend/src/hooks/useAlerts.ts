/** Send notifications for the same device alerts shown on the Dashboard. */
import { useEffect, useRef } from 'react';
import type { SetAlert } from '../utils/sensorSets';
import useAppStore from '../store/useAppStore';
import { syncSensorNotifications } from '../services/sensorNotificationHistory';

export default function useAlerts(currentAlerts: SetAlert[], measuredKeys: readonly string[], scope: string, crop: string) {
  const uid = useAppStore(state => state.user?.id);
  const preferences = useAppStore(state => state.user?.preferences?.notifications);
  const currentContext = useRef({ scope, crop });
  const mounted = useRef(false);
  currentContext.current = { scope, crop };
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (!uid || !scope) return;
    void syncSensorNotifications(uid, scope, crop, currentAlerts, measuredKeys,
      alert => useAppStore.getState().user?.preferences?.notifications?.[alert.type]?.app !== false,
      () => mounted.current && useAppStore.getState().user?.id === uid &&
        currentContext.current.scope === scope && currentContext.current.crop === crop);
  }, [uid, scope, crop, currentAlerts, measuredKeys, preferences]);
}
