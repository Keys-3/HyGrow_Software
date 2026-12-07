import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';
import { Mail, Smartphone } from 'lucide-react-native';
import {
  coolifyMinimumPasswordLength, coolifyPasswordResetMethods, finishCoolifyPasswordResetCode,
  requestCoolifyPasswordResetCode, type PasswordResetChannel,
} from '../services/coolifyAccount';
import type { User } from '../store/slices/authSlice';
import { borderRadius, buttonLabelAlignment, spacing, typography, useThemeColors } from '../theme/theme';
import { PressableScale } from './PressableScale';
import SurfaceDialog from './SurfaceDialog';

const channels = [
  { id: 'email', label: 'Send to email', icon: Mail },
  { id: 'phone', label: 'Send to phone', icon: Smartphone },
] as const;

export default function PasswordResetDialog({ user, onClose, onContacts, onReset }: {
  user: User; onClose: () => void; onContacts: () => void; onReset: () => void;
}) {
  const theme = useThemeColors();
  const [methods, setMethods] = useState<Awaited<ReturnType<typeof coolifyPasswordResetMethods>>>();
  const [loadAttempt, retryLoad] = useState(0);
  const [channel, setChannel] = useState<PasswordResetChannel>();
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const working = useRef(false);

  useEffect(() => {
    let active = true;
    coolifyPasswordResetMethods().then(options => { if (active) setMethods(options); })
      .catch(reason => { if (active) setError(reason.message || 'Could not load recovery options.'); });
    return () => { active = false; };
  }, [loadAttempt]);

  async function run(action: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    try { await action(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Try again.'); }
    finally { working.current = false; setBusy(false); }
  }

  function send(next: PasswordResetChannel) {
    void run(async () => {
      await requestCoolifyPasswordResetCode(next);
      setChannel(next);
      setCode('');
      setMessage('Code sent. It expires in 10 minutes.');
    });
  }

  const input = [styles.input, { borderColor: theme.borderStrong, backgroundColor: theme.surface, color: theme.text }];
  const copy = [typography.bodySmall, { color: theme.textSecondary }];
  const button = (label: string, onPress: () => void, primary = false, disabled = false) => <PressableScale
    accessibilityRole="button" disabled={busy || disabled} onPress={onPress} style={[styles.button, {
      backgroundColor: primary ? theme.primary : theme.surface,
      borderColor: primary ? theme.primary : theme.borderStrong, opacity: busy || disabled ? 0.55 : 1,
    }]}><Text style={[styles.buttonLabel, { color: primary ? theme.adapt('#101914', '#FFFFFF') : theme.text }]}>{label}</Text></PressableScale>;

  return <SurfaceDialog title="Reset password" testID="password-reset-dialog" keyboardAware
    onClose={() => { if (!working.current) onClose(); }}>
    {!methods ? (error ? <View style={styles.actions}>{button('Try again', () => {
      setError('');
      retryLoad(attempt => attempt + 1);
    })}</View> : <ActivityIndicator color={theme.accent} accessibilityLabel="Loading recovery options" />) : !channel ? <>
      <Text style={copy}>{methods.email || methods.phone ? 'Choose where HyGrow should send your reset code.'
        : 'A verified contact with delivery available is required to receive a reset code.'}</Text>
      {channels.filter(item => methods[item.id]).map(({ id, label, icon: Icon }) => <PressableScale key={id}
        accessibilityRole="button" disabled={busy} onPress={() => send(id)} style={[styles.method, { borderColor: theme.borderStrong }]}>
        <Icon size={18} color={theme.accent} aria-hidden />
        <View style={styles.methodCopy}>
          <Text style={[styles.buttonLabel, { color: theme.text }]}>{label}</Text>
          <Text style={copy}>{id === 'email' ? user.email : user.phone}</Text>
        </View>
      </PressableScale>)}
      {!methods.email && !methods.phone && <View style={styles.actions}>{button('Manage contacts', onContacts, true)}</View>}
    </> : <>
      <Text style={copy}>Enter the six-digit code sent to {channel === 'email' ? user.email : user.phone}.</Text>
      <TextInput accessibilityLabel="Reset code" placeholder="Six-digit code" placeholderTextColor={theme.textMuted}
        value={code} onChangeText={value => setCode(value.replace(/\D/g, '').slice(0, 6))} editable={!busy}
        keyboardType="number-pad" autoComplete="one-time-code" maxLength={6} style={input} />
      <TextInput accessibilityLabel="New password" placeholder="New password" placeholderTextColor={theme.textMuted}
        value={password} onChangeText={setPassword} editable={!busy} secureTextEntry autoComplete="new-password"
        maxLength={128} style={input} />
      <Text style={copy}>Use at least {coolifyMinimumPasswordLength} characters. A reset signs you out on all devices.</Text>
      <View style={styles.actions}>
        {button('Resend code', () => send(channel))}
        {button(busy ? 'Please wait…' : 'Reset password', () => void run(async () => {
          await finishCoolifyPasswordResetCode(code, password);
          onReset();
        }), true, code.length !== 6 || password.length < coolifyMinimumPasswordLength)}
      </View>
      {methods.email && methods.phone && button('Choose another contact', () => { setChannel(undefined); setError(''); setMessage(''); })}
    </>}
    {message && <Text accessibilityLiveRegion="polite" style={copy}>{message}</Text>}
    {error && <Text accessibilityRole="alert" style={[typography.bodySmall, { color: theme.danger }]}>{error}</Text>}
  </SurfaceDialog>;
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: spacing.sm, marginTop: spacing.xs },
  method: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 52, borderWidth: 1,
    borderRadius: borderRadius.md, padding: spacing.sm },
  methodCopy: { flex: 1, minWidth: 0, gap: spacing.xxs },
  input: { ...typography.body, minHeight: 48, borderWidth: 1, borderRadius: borderRadius.md, paddingHorizontal: spacing.md },
  button: { minHeight: 44, justifyContent: 'center', borderWidth: 1, borderRadius: borderRadius.md,
    paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
  buttonLabel: { ...typography.bodySmall, ...buttonLabelAlignment, fontWeight: '700', flexShrink: 1 },
});
