import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { KeyRound, ShieldCheck } from 'lucide-react-native';
import { auth } from '../../firebase';
import { googleAccountError } from '../hooks/useGoogleAccount';
import { finishGoogleAccountTab, type GoogleTabResult } from '../services/googleAccountRedirect';
import { UNLINKED_GOOGLE } from '../services/googleAccountProfile';
import { borderRadius, buttonLabelAlignment, spacing, typography, useThemeColors } from '../theme/theme';
import { PressableScale } from './PressableScale';

export default function GoogleAccountTab() {
  const router = useRouter();
  const theme = useThemeColors();
  const started = useRef(false);
  const [result, setResult] = useState<GoogleTabResult>();
  const [error, setError] = useState('');
  const [canCreateAccount, setCanCreateAccount] = useState(false);
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [passwordSaved, setPasswordSaved] = useState(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void finishGoogleAccountTab().then(setResult).catch(error => {
      setCanCreateAccount(error?.code === UNLINKED_GOOGLE);
      setError(googleAccountError(error, 'Google could not finish. Return to HyGrow and try again.') || 'Google sign-in was canceled.');
    });
  }, []);

  const setPasswordMode = result?.action === 'set-password' && !passwordSaved;
  const progress = !result && !error;
  const title = setPasswordMode ? 'Set a password' : 'Google account';
  const description = setPasswordMode ? 'Use at least 6 characters.'
    : error || (progress ? 'Opening Google…' : passwordSaved ? 'Password added.'
    : result?.action === 'link' ? 'Google account linked.' : 'You are signed in.');

  async function save() {
    if (result?.action !== 'set-password' || password.length < 6 || saving) return;
    setError('');
    setSaving(true);
    try {
      await result.save(password);
      setPassword('');
      setPasswordSaved(true);
    } catch (error) {
      setError(googleAccountError(error, 'Could not save the password. Try again.'));
    } finally {
      setSaving(false);
    }
  }

  function returnToApp() {
    router.replace(auth.currentUser && result?.action !== 'sign-in' ? '/(tabs)/settings' : '/login');
  }

  return (
    <View style={[styles.page, { backgroundColor: theme.background }]}>
      <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        {setPasswordMode ? <KeyRound size={24} color={theme.primary} /> : <ShieldCheck size={24} color={theme.primary} />}
        <Text accessibilityRole="header" style={[typography.h2, { color: theme.text }]}>{title}</Text>
        <Text accessibilityLiveRegion="polite" accessibilityRole={error && !setPasswordMode ? 'alert' : undefined} style={[typography.body, { color: error && !setPasswordMode ? theme.danger : theme.textSecondary }]}>{description}</Text>
        {progress && <ActivityIndicator color={theme.primary} />}
        {setPasswordMode && <>
          <TextInput
            accessibilityLabel="New password"
            placeholder="New password"
            placeholderTextColor={theme.textMuted}
            autoComplete="new-password"
            secureTextEntry
            value={password}
            onChangeText={setPassword}
            onSubmitEditing={save}
            style={[styles.input, typography.body, { borderColor: theme.border, color: theme.text }]}
          />
          {error ? <Text accessibilityRole="alert" style={[typography.body, { color: theme.danger }]}>{error}</Text> : null}
          <PressableScale accessibilityRole="button" onPress={save} disabled={password.length < 6 || saving} style={[styles.action, { backgroundColor: theme.primary, opacity: password.length < 6 ? 0.6 : 1 }]}>
            <Text style={[styles.actionLabel, { color: theme.adapt('#111914', '#FFFFFF') }]}>{saving ? 'Saving…' : 'Save password'}</Text>
          </PressableScale>
        </>}
        {canCreateAccount && (
          <PressableScale accessibilityRole="button" onPress={() => router.replace('/login?mode=signup')} style={[styles.action, { backgroundColor: theme.action }]}>
            <Text style={[styles.actionLabel, { color: theme.actionText }]}>Create an account</Text>
          </PressableScale>
        )}
        {!progress && <PressableScale accessibilityRole="button" onPress={returnToApp} style={styles.action}>
          <Text style={[styles.actionLabel, { color: theme.primary }]}>{setPasswordMode ? 'Cancel' : 'Return to HyGrow'}</Text>
        </PressableScale>}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: spacing.lg },
  card: { width: '100%', maxWidth: 420, borderWidth: 1, borderRadius: borderRadius.xl, padding: spacing.lg, gap: spacing.md },
  input: { minHeight: 48, paddingHorizontal: spacing.md, borderWidth: 1, borderRadius: borderRadius.md },
  action: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: borderRadius.md },
  actionLabel: { ...typography.body, ...buttonLabelAlignment },
});
