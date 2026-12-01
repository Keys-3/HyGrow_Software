import { Platform } from 'react-native';
import type * as ExpoNotifications from 'expo-notifications';
import type { NotificationSeverity } from '../utils/notificationPreferences';

const androidChannels = {
  warning: 'sensor-warnings',
  critical: 'critical-sensor-alerts',
};

let notifications: typeof ExpoNotifications | undefined;
try {
  const native: typeof ExpoNotifications = require('expo-notifications');
  native.setNotificationHandler({
    handleNotification: async () => ({
      shouldPlaySound: true,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
  notifications = native;
} catch {
  // Local notifications require the native module in installed builds.
}

let androidSetup: Promise<unknown> | undefined;
export async function prepareAndroidNotificationChannels() {
  if (Platform.OS !== 'android' || !notifications) return;
  const native = notifications;
  androidSetup ??= Promise.all([
    native.setNotificationChannelAsync(androidChannels.warning, {
      name: 'Sensor warnings',
      importance: native.AndroidImportance.DEFAULT,
    }),
    native.setNotificationChannelAsync(androidChannels.critical, {
      name: 'Critical sensor alerts',
      importance: native.AndroidImportance.HIGH,
    }),
  ]).catch(error => {
    androidSetup = undefined;
    throw error;
  });
  await androidSetup;
}

export const notificationService = {
  async sendLocalNotification(title: string, body: string, data: { sensorKey: string; type: NotificationSeverity }, canSend: () => boolean) {
    try {
      if (Platform.OS === 'web') {
        if (typeof window === 'undefined' || !('Notification' in window) || window.Notification.permission !== 'granted') return false;
        if (!canSend()) return false;
        new window.Notification(title, { body });
        return true;
      }

      const native = notifications;
      if (!native) return false;
      const permission = await native.getPermissionsAsync();
      if (!permission.granted && permission.ios?.status !== native.IosAuthorizationStatus.PROVISIONAL) return false;

      const channelId = androidChannels[data.type];
      if (Platform.OS === 'android') {
        await prepareAndroidNotificationChannels();
        const channel = await native.getNotificationChannelAsync(channelId);
        if (!channel || channel.importance === native.AndroidImportance.NONE) return false;
      }
      if (!canSend()) return false;
      await native.scheduleNotificationAsync({
        content: {
          title,
          body,
          data,
          sound: true,
          priority: data.type === 'critical' ? native.AndroidNotificationPriority.HIGH : native.AndroidNotificationPriority.DEFAULT,
        },
        trigger: Platform.OS === 'android' ? { channelId } : null,
      });
      return true;
    } catch (error) {
      console.warn('Error scheduling local notification:', error);
      return false;
    }
  },
};
