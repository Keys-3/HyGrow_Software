import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, View } from 'react-native';
import { Redirect, useLocalSearchParams } from 'expo-router';
import CoolifyGoogleButton from '../src/components/CoolifyGoogleButton';
import { GoogleMark } from '../src/components/GoogleMark';
import { PressableScale } from '../src/components/PressableScale';
import { authorizeCoolifyGoogleMobile, usesCoolifyAccounts } from '../src/services/coolifyAccount';
import { borderRadius, spacing, typography, useThemeColors } from '../src/theme/theme';

const handoffValue = /^[A-Za-z0-9_-]{43}$/;
const hasHandoffValue = value => typeof value === 'string' && value.length === 43 && handoffValue.test(value);

function openApp(callback) {
  try {
    window.location.assign(callback);
  } catch {
    // The browser can block an automatic return. Keep the manual action visible.
  }
}

function GoogleMobileCard({ children, title = 'Continue with Google' }) {
  const theme = useThemeColors();
  return (
    <View style={[styles.page, { backgroundColor: theme.background }]}>
      <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <GoogleMark />
        <Text accessibilityRole="header" style={[typography.h2, { color: theme.text }]}>
          {title}
        </Text>
        {children}
      </View>
    </View>
  );
}

function GoogleMobileHandoff({ challenge, state, role, purpose }) {
  const theme = useThemeColors();
  const [callback, setCallback] = useState('');
  const [showReturn, setShowReturn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!callback) return undefined;
    openApp(callback);
    const timer = setTimeout(() => setShowReturn(true), 1200);
    return () => clearTimeout(timer);
  }, [callback]);

  async function authorize(credential, nonce) {
    setError('');
    setBusy(true);
    try {
      const { code } = await authorizeCoolifyGoogleMobile(credential, nonce, challenge, role, purpose);
      if (!hasHandoffValue(code)) throw new Error('Google could not return to HyGrow. Try again.');
      setCallback(`hygrow-auth://google-mobile?code=${code}&state=${state}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <GoogleMobileCard title={purpose ? 'Verify your Google account' : undefined}>
      <Text accessibilityLiveRegion="polite" style={[typography.body, { color: theme.textSecondary }]}>
        {callback ? 'Returning to HyGrow…' : busy ? 'Checking your Google sign-in…'
          : purpose ? 'Choose the Google account linked to HyGrow.'
            : 'Choose your Google account to continue to the HyGrow app.'}
      </Text>
      {error ? (
        <Text accessibilityRole="alert" style={[typography.body, { color: theme.danger }]}>{error}</Text>
      ) : null}
      {callback && showReturn ? (
        <PressableScale accessibilityRole="button" onPress={() => openApp(callback)} style={[styles.action, { backgroundColor: theme.action }]}>
          <Text style={[typography.body, { color: theme.actionText }]}>Return to HyGrow</Text>
        </PressableScale>
      ) : callback ? <ActivityIndicator color={theme.primary} /> : (
        <>
          {busy && <ActivityIndicator color={theme.primary} />}
          <CoolifyGoogleButton
            mode={role ? 'signup' : 'signin'}
            onCredential={authorize}
            onError={failure => setError(failure instanceof Error ? failure.message : 'Google sign-in could not finish. Try again.')}
          />
        </>
      )}
    </GoogleMobileCard>
  );
}

export default function GoogleMobileRoute() {
  const { challenge, state, role, purpose } = useLocalSearchParams();
  const theme = useThemeColors();
  if (Platform.OS !== 'web' || !usesCoolifyAccounts) return <Redirect href="/login" />;

  if (!hasHandoffValue(challenge) || !hasHandoffValue(state) || (role !== undefined && role !== 'farmer' && role !== 'customer') ||
      (purpose !== undefined && ((purpose !== 'password' && purpose !== 'account') || role !== undefined))) {
    return (
      <GoogleMobileCard>
        <Text accessibilityRole="alert" style={[typography.body, { color: theme.textSecondary }]}>
          Open Google sign-in from the HyGrow app and try again.
        </Text>
      </GoogleMobileCard>
    );
  }

  return <GoogleMobileHandoff key={`${challenge}:${state}:${role ?? ''}:${purpose ?? ''}`}
    challenge={challenge} state={state} role={role} purpose={purpose} />;
}

const styles = StyleSheet.create({
  page: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: spacing.lg },
  card: { width: '100%', maxWidth: 420, borderWidth: 1, borderRadius: borderRadius.xl, padding: spacing.lg, gap: spacing.md },
  action: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: borderRadius.md },
});
