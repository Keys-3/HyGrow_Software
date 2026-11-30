/** Send notifications for the same device alerts shown on the Dashboard. */
import { useEffect } from 'react';
import type { SetAlert } from '../utils/sensorSets';
import useAppStore from '../store/useAppStore';
export default function useAlerts(currentAlerts: SetAlert[]) {
  const activeAlerts = useAppStore(state => state.activeAlerts);
  const addAlert = useAppStore(state => state.addAlert);
  const removeAlert = useAppStore(state => state.removeAlert);
  useEffect(() => {
    const ids = new Set(currentAlerts.map(alert => alert.id));
    activeAlerts.forEach(alert => { if (alert.id.startsWith('alert-') && !ids.has(alert.id)) removeAlert(alert.id); });
    currentAlerts.forEach(alert => {
      const old = activeAlerts.find(item => item.id === alert.id);
      if (!old) addAlert(alert);
    });
  }, [currentAlerts, activeAlerts, addAlert, removeAlert]);
}
