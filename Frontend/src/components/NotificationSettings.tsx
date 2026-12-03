import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { Bell, Mail, MessageSquare } from 'lucide-react-native';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../../firebase';
import { coolifyNotificationSettings, usesCoolifyAccounts, type NotificationSettings as CloudSettings } from '../services/coolifyAccount';
import { permissionManager } from '../services/permissionManager';
import useAppStore from '../store/useAppStore';
import { borderRadius, spacing, typography, useThemeColors } from '../theme/theme';
import { normalizeNotificationPreferences, notificationSeverities, type NotificationSeverity } from '../utils/notificationPreferences';
import { PressableScale } from './PressableScale';
import { SettingsCard, SettingsRow } from './SettingsLayout';

const channels = [
  { id: 'app', title: 'App notifications', icon: Bell },
  { id: 'email', title: 'Email', icon: Mail },
  { id: 'sms', title: 'SMS', icon: MessageSquare },
] as const;

export function NotificationSettings({ uid }: { uid: string }) {
  const theme = useThemeColors();
  const styles = createStyles(theme);
  const initial = useAppStore(state => state.user?.preferences?.notifications);
  const [preferences, setPreferences] = useState(() => normalizeNotificationPreferences(initial));
  const [contacts, setContacts] = useState<CloudSettings['contacts']>();
  const [retry, setRetry] = useState(0);
  const [pending, setPending] = useState(usesCoolifyAccounts);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [verify, setVerify] = useState<'email' | 'sms' | null>(null);
  const [code, setCode] = useState('');
  const [appPermission, setAppPermission] = useState<boolean>();
  const mounted = useRef(false);
  const sending = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    let active = true;
    void permissionManager.checkPermissions().then(result => { if (active) setAppPermission(result.notifications); });
    if (usesCoolifyAccounts) {
      setPending(true);
      setError('');
      coolifyNotificationSettings(uid).then(result => {
        if (!active) return;
        setPreferences(result.preferences);
        setContacts(result.contacts);
      }).catch(error => {
        if (active) setError(error.message);
      }).finally(() => {
        if (active) setPending(false);
      });
    }
    return () => { active = false; };
  }, [uid, retry]);

  async function perform(action: () => Promise<void>) {
    if (sending.current || pending) return;
    sending.current = true;
    setPending(true);
    setError('');
    setMessage('');
    try { await action(); }
    catch (error) {
      if (mounted.current) setError(error instanceof Error ? error.message : 'Could not update notifications.');
    } finally {
      sending.current = false;
      if (mounted.current) setPending(false);
    }
  }

  async function allowAppNotifications() {
    const allowed = await permissionManager.requestNotifications();
    if (mounted.current) setAppPermission(allowed);
    if (!allowed) throw new Error('Allow notifications in your device settings.');
  }

  function setChannel(severity: NotificationSeverity, channel: typeof channels[number]['id'], enabled: boolean) {
    void perform(async () => {
      if (channel === 'app' && enabled && !appPermission) await allowAppNotifications();
      const next = { ...preferences, [severity]: { ...preferences[severity], [channel]: enabled } };
      if (usesCoolifyAccounts) await coolifyNotificationSettings(uid, next);
      else await updateDoc(doc(db, 'users', uid), { 'preferences.notifications': next });
      const store = useAppStore.getState();
      if (store.user?.id === uid) store.updateUser({ preferences: { ...store.user.preferences, notifications: next } });
      if (mounted.current) setPreferences(next);
    });
  }

  function verifyContact(channel: 'email' | 'sms', enteredCode?: string) {
    void perform(async () => {
      const next = await coolifyNotificationSettings(uid, undefined, { channel, code: enteredCode });
      if (!mounted.current) return;
      const verified = next.contacts[channel].verified;
      if (verified && enteredCode) Keyboard.dismiss();
      setContacts(next.contacts);
      setCode('');
      setVerify(verified ? null : channel);
      setMessage(verified ? 'Contact verified.' : 'Verification code sent.');
    });
  }

  if (usesCoolifyAccounts && !contacts) return <SettingsCard style={styles.feedbackCard}>
    {pending ? <ActivityIndicator color={theme.primary} accessibilityLabel="Loading notification settings" /> : <>
      <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
      <Action label="Retry" styles={styles} onPress={() => setRetry(value => value + 1)} />
    </>}
  </SettingsCard>;

  return <View style={styles.layout}>
    <View style={styles.channels} testID="settings-notification-channels">
      {channels.map(({ id, title, icon }) => {
        const contact = id !== 'app' ? contacts?.[id] : null;
        const description = id === 'app' ? undefined
          : !contact?.configured ? 'Delivery unavailable'
            : contact.address ?? 'Add a phone number in Account';
        return <SettingsCard key={id}>
          <SettingsRow first icon={icon} title={title} description={description} />
          {notificationSeverities.map(severity => {
            const label = severity === 'warning' ? 'Warnings' : 'Critical alerts';
            const enabled = preferences[severity][id];
            const canEnable = id === 'app' || Boolean(contact?.configured && contact.verified);
            const disabled = pending || (!enabled && !canEnable);
            return <SettingsRow key={severity} title={label}>
              <PressableScale accessibilityRole="switch" accessibilityLabel={title + ' ' + label.toLowerCase()}
                accessibilityState={{ checked: enabled, disabled }} style={styles.switchTarget} disabled={disabled}
                onPress={() => setChannel(severity, id, !enabled)}>
                <View pointerEvents="none" aria-hidden importantForAccessibility="no-hide-descendants">
                  <Switch value={enabled} disabled={disabled} trackColor={{ true: theme.primary, false: theme.borderStrong }} />
                </View>
              </PressableScale>
            </SettingsRow>;
          })}
          {id === 'app' && appPermission === false && <View style={styles.cardActions}>
            <Action label="Allow notifications" styles={styles}
              disabled={pending} onPress={() => { void perform(allowAppNotifications); }} />
          </View>}
          {id !== 'app' && contact?.configured && contact.address && !contact.verified &&
            <View style={styles.cardActions}>{verify === id ? <View style={styles.verification}>
              <TextInput accessibilityLabel="Verification code" placeholder="Six-digit code" placeholderTextColor={theme.textMuted}
                value={code} onChangeText={value => setCode(value.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad"
                autoComplete={id === 'email' ? 'one-time-code' : 'sms-otp'} maxLength={6} style={styles.input} />
              <Action label="Verify code" styles={styles} disabled={pending || !/^\d{6}$/.test(code)} onPress={() => verifyContact(id, code)} />
            </View> : <Action label={id === 'email' ? 'Verify email' : 'Verify phone number'} styles={styles}
              disabled={pending} onPress={() => verifyContact(id)} />}</View>}
        </SettingsCard>;
      })}
    </View>
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    {message ? <Text accessibilityLiveRegion="polite" style={styles.status}>{message}</Text> : null}
  </View>;
}

function Action({ label, onPress, styles, disabled }: {
  label: string; onPress: () => void; styles: ReturnType<typeof createStyles>; disabled?: boolean;
}) {
  return <PressableScale accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
    style={[styles.action, disabled && styles.disabled]}><Text style={styles.actionLabel}>{label}</Text></PressableScale>;
}

const createStyles = (theme: ReturnType<typeof useThemeColors>) => StyleSheet.create({
  layout: { gap: spacing.md },
  channels: { gap: spacing.md },
  feedbackCard: { padding: spacing.md, gap: spacing.sm },
  cardActions: { paddingHorizontal: spacing.md, paddingBottom: spacing.md },
  verification: { gap: spacing.sm },
  switchTarget: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  input: { minHeight: 44, width: '100%', borderWidth: 1, borderColor: theme.border,
    borderRadius: borderRadius.md, color: theme.text, paddingHorizontal: spacing.sm, ...typography.body },
  action: { minHeight: 44, alignSelf: 'flex-start', justifyContent: 'center', paddingHorizontal: spacing.md,
    borderWidth: 1, borderRadius: borderRadius.md, borderColor: theme.borderStrong },
  actionLabel: { ...typography.bodySmall, color: theme.primary, fontWeight: '700' },
  disabled: { opacity: 0.55 },
  error: { ...typography.bodySmall, color: theme.dangerDark },
  status: { ...typography.bodySmall, color: theme.textSecondary },
});
