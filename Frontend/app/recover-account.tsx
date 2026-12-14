import { BotanicalSprig } from '../src/components/BotanicalSprig';
import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import Head from 'expo-router/head';
import { CommonActions } from 'expo-router/react-navigation';
import { BrandIcon } from '../src/components/BrandIcon';
import { PageScrollView } from '../src/components/layout/PageScrollView';
import { PressableScale } from '../src/components/PressableScale';
import { SettingsCard } from '../src/components/SettingsLayout';
import { confirmCoolifyAccountLink, coolifyMinimumPasswordLength, restoreCoolifyAccount } from '../src/services/coolifyAccount';
import useAppStore from '../src/store/useAppStore';
import { borderRadius, spacing, typography, useThemeColors } from '../src/theme/theme';

const complete = {
  'password-reset': { title: 'Password reset', text: 'Sign in with your new password.' },
  'email-verified': { title: 'Email verified', text: 'You can now use this email to recover your password.' },
  'email-pending': { title: 'Email confirmed', text: 'Open the link sent to the other address to finish changing your sign-in email.' },
  'email-changed': { title: 'Sign-in email changed', text: 'Sign in using your new email address or your linked Google account.' },
};

export default function RecoverAccount() {
  const router = useRouter();
  const navigation = useNavigation();
  const theme = useThemeColors();
  const { mode, '#': fragment } = useLocalSearchParams<{ mode?: string; '#'?: string }>();
  const resetting = mode === 'reset';
  const knownMode = resetting || mode === 'verify' || mode === 'email-change';
  const [token, setToken] = useState(typeof fragment === 'string' ? fragment : '');
  const valid = knownMode && /^[A-Za-z0-9_-]{43}$/.test(token);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<keyof typeof complete>();
  const pending = useRef(false);

  useEffect(() => {
    if (typeof fragment !== 'string' || !fragment) return;
    setToken(fragment);
    setStatus(undefined);
    setError('');
    setPassword('');
    setConfirmation('');
    navigation.dispatch(CommonActions.setParams({ '#': '' }));
  }, [fragment, navigation]);

  async function submit() {
    if (!valid || pending.current) return;
    if (resetting && (password.length < coolifyMinimumPasswordLength || password !== confirmation)) {
      setError(password.length < coolifyMinimumPasswordLength
        ? `Use at least ${coolifyMinimumPasswordLength} characters.` : 'The two passwords don’t match.');
      return;
    }
    setError('');
    setBusy(true);
    pending.current = true;
    try {
      const result = await confirmCoolifyAccountLink(token, resetting ? password : undefined);
      setStatus(result);
      setToken('');
      setPassword('');
      setConfirmation('');
      if (result === 'email-verified') {
        const profile = await restoreCoolifyAccount().catch(() => null);
        if (profile && useAppStore.getState().user?.id === profile.id) useAppStore.getState().updateUser(profile);
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not confirm the link. Try again.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const title = status ? complete[status].title : !valid ? 'Open an account link'
    : resetting ? 'Reset your password' : mode === 'verify' ? 'Verify your email' : 'Approve email change';
  const instructions = status ? complete[status].text : !valid ? 'Request a new link from HyGrow and open it from your email.'
    : resetting ? 'Choose a new password for your HyGrow account.' : 'Confirm that you requested this change to your HyGrow account.';
  const fieldStyle = [styles.field, { borderColor: theme.borderStrong, color: theme.text }];
  const linkToSettings = status === 'email-verified' && Boolean(useAppStore.getState().user);

  function finish() {
    if (linkToSettings) router.replace('/settings?section=security');
    else if (Platform.OS === 'web') window.location.replace('/login');
    else router.replace('/login');
  }

  return <PageScrollView contentContainerStyle={styles.page} automaticallyAdjustKeyboardInsets>
    <Head><meta name="referrer" content="no-referrer" /></Head>
    <SettingsCard style={styles.card}>
      <View style={styles.heading}>
        <View style={styles.emblem}><BotanicalSprig width={72} /><BrandIcon size={44} /><BotanicalSprig width={72} mirror /></View>
        <Text role="heading" aria-level={1} style={[typography.h1, { color: theme.text, textAlign: 'center' }]}>{title}</Text>
        <Text style={[typography.body, { color: theme.textSecondary, textAlign: 'center' }]}>{instructions}</Text>
      </View>
      {valid && resetting && <>
        <TextInput accessibilityLabel="New password" placeholder="New password" placeholderTextColor={theme.textMuted}
          value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" maxLength={128}
          editable={!busy} style={fieldStyle} />
        <TextInput accessibilityLabel="Confirm new password" placeholder="Confirm password" placeholderTextColor={theme.textMuted}
          value={confirmation} onChangeText={setConfirmation} secureTextEntry autoComplete="new-password" maxLength={128}
          editable={!busy} style={fieldStyle} returnKeyType="done" onSubmitEditing={submit} />
      </>}
      {error ? <Text accessibilityRole="alert" style={[typography.bodySmall, { color: theme.danger }]}>{error}</Text> : null}
      <PressableScale accessibilityRole="button" disabled={busy} onPress={valid ? submit : finish}
        style={[styles.action, { backgroundColor: theme.action, opacity: busy ? 0.65 : 1 }]}>
        <Text style={[styles.actionText, { color: theme.actionText }]}>
          {busy ? 'Please wait…' : valid ? (resetting ? 'Reset password' : 'Confirm') : (linkToSettings ? 'Back to security settings' : 'Go to sign-in')}
        </Text>
      </PressableScale>
    </SettingsCard>
  </PageScrollView>;
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, justifyContent: 'center', padding: spacing.md, maxWidth: 592 },
  emblem: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  heading: { alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm },
  card: { padding: spacing.lg, gap: spacing.md, width: '100%' },
  field: { ...typography.body, minHeight: 48, borderWidth: 1, borderRadius: borderRadius.md, paddingHorizontal: spacing.md },
  action: { minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: borderRadius.md, padding: spacing.sm },
  actionText: { ...typography.body, fontWeight: '700' },
});
