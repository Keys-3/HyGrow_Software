import { useRef, useState } from 'react';
import { Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import type { User } from '../store/slices/authSlice';
import {
  changeCoolifyEmail, changeCoolifyPhone, getCoolifyToken, restoreCoolifyAccount, sendCoolifyEmailVerification,
  verifyCoolifyGoogleAccount, verifyCoolifyGoogleAccountOnMobile,
} from '../services/coolifyAccount';
import { coolifyGoogleMobileAvailable } from '../services/coolifyGoogleMobile';
import { borderRadius, spacing, typography, useThemeColors } from '../theme/theme';
import CoolifyGoogleButton from './CoolifyGoogleButton';
import { GoogleMark } from './GoogleMark';
import { MobileNumberField, mobileNumberParts } from './MobileNumberField';
import { PressableScale } from './PressableScale';
import { SettingsGroup, SettingsRow } from './SettingsLayout';

export function AccountContactSettings({ user, onProfile }: { user: User; onProfile: (profile: User) => void }) {
  const theme = useThemeColors();
  const [editing, setEditing] = useState<'email' | 'phone'>();
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState(() => mobileNumberParts(user));
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();
  const [verificationSent, setVerificationSent] = useState(false);
  const pending = useRef(false);
  const verified = user.emailVerified === true;
  const requiresGoogle = user.hasPassword === false && user.googleLinked === true;

  async function run(action: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setFeedback(undefined);
    try { await action(); }
    catch (error) { setFeedback({ text: error instanceof Error ? error.message : 'Try again.', error: true }); }
    finally { pending.current = false; setBusy(false); }
  }

  async function refreshProfile() {
    const profile = await restoreCoolifyAccount();
    if (profile?.id !== user.id) throw new Error('Your sign-in session changed.');
    onProfile(profile);
    return profile;
  }

  function edit(section?: 'email' | 'phone') {
    setEditing(section);
    setPassword('');
    setEmail('');
    setPhone(mobileNumberParts(user));
    setFeedback(undefined);
  }

  const input = [styles.input, { backgroundColor: theme.surface, borderColor: theme.borderStrong, color: theme.text }];
  const button = (label: string, onPress: () => void, { primary = false, google = false } = {}) =>
    <PressableScale accessibilityRole="button" disabled={busy} onPress={onPress}
      style={[styles.button, { borderColor: theme.borderStrong, backgroundColor: primary ? theme.action : theme.surface,
        opacity: busy ? 0.55 : 1 }]}>
      {google && <GoogleMark />}
      <Text style={[styles.buttonText, { color: primary ? theme.actionText : theme.text }]}>{label}</Text>
    </PressableScale>;

  async function submit(googleProof?: { credential: string; nonce: string }) {
    await run(async () => {
      if (!editing) return;
      if (editing === 'email' && !email.trim()) throw new Error('Enter your new email address.');
      if (!requiresGoogle && !password) throw new Error('Enter your current password.');
      const session = getCoolifyToken();
      if (requiresGoogle) {
        if (googleProof) await verifyCoolifyGoogleAccount(googleProof);
        else if (!await verifyCoolifyGoogleAccountOnMobile()) return;
      }
      if (!session || getCoolifyToken() !== session) throw new Error('Your sign-in session changed.');
      const proof = requiresGoogle ? undefined : password;
      if (editing === 'email') {
        await changeCoolifyEmail(email.trim(), proof);
        edit();
        setFeedback({ text: 'Approve the change from both your current and new inboxes within 20 minutes.' });
      } else {
        onProfile(await changeCoolifyPhone(phone.region, phone.number, proof));
        edit();
        setFeedback({ text: 'Mobile number updated.' });
      }
    });
  }

  return <SettingsGroup title="Email and mobile">
    <SettingsRow first title="Sign-in email" description={user.email} onPress={busy ? undefined : () => edit('email')} />
    <SettingsRow title="Mobile number" description={user.phone || 'No mobile number saved'}
      onPress={busy ? undefined : () => edit('phone')} />
    {editing ? (
      <View style={[styles.form, { borderColor: theme.border }]}>
        <Text role="heading" aria-level={3} style={[typography.h3, { color: theme.text }]}>
          {editing === 'email' ? 'Change sign-in email' : 'Change mobile number'}
        </Text>
        {editing === 'email' ? (
          <TextInput accessibilityLabel="New email address" placeholder="New email address" placeholderTextColor={theme.textMuted}
            keyboardType="email-address" autoComplete="email" autoCapitalize="none" autoCorrect={false} editable={!busy}
            value={email} onChangeText={setEmail} maxLength={254} style={input} />
        ) : (
          <MobileNumberField region={phone.region} number={phone.number} disabled={busy}
            onRegion={region => setPhone(value => ({ ...value, region }))}
            onNumber={number => setPhone(value => ({ ...value, number }))} />
        )}
        {!requiresGoogle && <TextInput accessibilityLabel="Current password" placeholder="Current password"
          placeholderTextColor={theme.textMuted} secureTextEntry autoComplete="current-password" editable={!busy}
          value={password} onChangeText={setPassword} maxLength={128} style={input} />}
        {requiresGoogle && Platform.OS === 'web' ? <CoolifyGoogleButton
          onCredential={(credential: string, nonce: string) => submit({ credential, nonce })}
          onError={(error: Error) => setFeedback({ text: error.message, error: true })} /> : null}
        <View style={styles.actions}>
          {button('Cancel', () => edit())}
          {!requiresGoogle && button(busy ? 'Please wait…' : editing === 'email' ? 'Send confirmation links' : 'Save number',
            () => { void submit(); }, { primary: true })}
          {requiresGoogle && coolifyGoogleMobileAvailable &&
            button(busy ? 'Please wait…' : 'Continue with Google', () => { void submit(); }, { google: true })}
        </View>
        {requiresGoogle && Platform.OS !== 'web' && !coolifyGoogleMobileAvailable &&
          <Text style={[typography.bodySmall, { color: theme.textSecondary }]}>Open HyGrow in your browser to verify with Google.</Text>}
      </View>
    ) : (
      <SettingsRow title={verified ? 'Recovery email verified' : 'Verify your email for account recovery'} stacked={!verified}
        description={verified ? undefined : 'Confirm access to your inbox before you need to reset your password.'}>
        {!verified && <View style={styles.actions}>
          {button(verificationSent ? 'Resend verification link' : 'Send verification link', () => void run(async () => {
            if (await sendCoolifyEmailVerification()) await refreshProfile();
            else {
              setVerificationSent(true);
              setFeedback({ text: 'Check your inbox for the verification link.' });
            }
          }))}
          {verificationSent && button('Check verification', () => void run(async () => {
            const profile = await refreshProfile();
            if (!profile.emailVerified) setFeedback({ text: 'Open the verification link from your inbox to finish.' });
          }))}
        </View>}
      </SettingsRow>
    )}
    {feedback && <Text accessibilityLiveRegion="polite" accessibilityRole={feedback.error ? 'alert' : undefined}
      style={[styles.feedback, { color: feedback.error ? theme.danger : theme.textSecondary }]}>{feedback.text}</Text>}
  </SettingsGroup>;
}

const styles = StyleSheet.create({
  form: { padding: spacing.md, gap: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  input: { ...typography.body, minHeight: 48, borderWidth: 1, borderRadius: borderRadius.md, paddingHorizontal: spacing.md },
  button: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    padding: spacing.sm, borderWidth: 1, borderRadius: borderRadius.md, gap: spacing.xs },
  buttonText: { ...typography.bodySmall, fontWeight: '700', flexShrink: 1 },
  feedback: { ...typography.bodySmall, marginHorizontal: spacing.md, marginBottom: spacing.md },
});
