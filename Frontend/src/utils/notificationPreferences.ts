export const notificationSeverities = ['warning', 'critical'] as const;
export const notificationChannels = ['app', 'email', 'sms'] as const;
export type NotificationSeverity = typeof notificationSeverities[number];
export type NotificationChannel = typeof notificationChannels[number];
export type NotificationPreferences = Record<NotificationSeverity, Record<NotificationChannel, boolean>>;

export function normalizeNotificationPreferences(raw: unknown): NotificationPreferences {
  const saved = raw as Partial<NotificationPreferences> | undefined;
  const channelFlags = (severity: NotificationSeverity) => {
    const flags = saved?.[severity];
    return {
      app: flags?.app !== false,
      email: flags?.email === true,
      sms: flags?.sms === true,
    };
  };
  return { warning: channelFlags('warning'), critical: channelFlags('critical') };
}
