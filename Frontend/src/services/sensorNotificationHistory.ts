import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SetAlert } from '../utils/sensorSets';
import { observeSensorAlerts, sensorNotificationMessage, type AlertEpisodes } from '../utils/sensorNotificationEpisodes';
import { notificationService } from './notificationService';

const cached = new Map<string, { episodes: AlertEpisodes; saved: string | null }>();
let delivery = Promise.resolve();

export function syncSensorNotifications(uid: string, scope: string, crop: string, alerts: readonly SetAlert[],
  measuredKeys: readonly string[], canSend: (alert: SetAlert) => boolean, isCurrent: () => boolean) {
  if (!measuredKeys.length) return;
  const key = 'hygrow:sensor-notifications:' + encodeURIComponent(JSON.stringify([uid, scope]));
  delivery = delivery.then(async () => {
    if (!isCurrent()) return;
    let state = cached.get(key);
    if (!state) {
      const saved = await AsyncStorage.getItem(key);
      let episodes: AlertEpisodes = {};
      try {
        const parsed = saved ? JSON.parse(saved) : null;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) episodes = parsed;
      } catch {
        // Replace unreadable history on the next successful observation.
      }
      state = { episodes, saved };
    }
    if (!isCurrent()) return;
    const { episodes, pending } = observeSensorAlerts(state.episodes, crop, alerts, measuredKeys);
    for (const alert of pending) {
      if (!isCurrent()) break;
      if (!canSend(alert)) continue;
      const { title, body } = sensorNotificationMessage(alert);
      const delivered = await notificationService.sendLocalNotification(title, body, { sensorKey: alert.sensorKey, type: alert.type },
        () => isCurrent() && canSend(alert));
      if (delivered) episodes[alert.sensorKey] = { ...episodes[alert.sensorKey], sent: alert.type };
    }
    state.episodes = episodes;
    cached.set(key, state);
    if (cached.size > 100) {
      const oldest = cached.keys().next();
      if (!oldest.done) cached.delete(oldest.value);
    }
    const serialized = Object.keys(episodes).length ? JSON.stringify(episodes) : null;
    if (serialized !== state.saved) {
      if (serialized === null) await AsyncStorage.removeItem(key);
      else await AsyncStorage.setItem(key, serialized);
      state.saved = serialized;
    }
  }).catch(() => {});
  return delivery;
}
