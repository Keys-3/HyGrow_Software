import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { MailCheck, Smartphone } from 'lucide-react-native';
import { getCoolifyToken, isCoolifySessionOffline, restoreCoolifyAccount, sendCoolifyEmailVerification } from '../services/coolifyAccount';
import type { User } from '../store/slices/authSlice';
import useAppStore from '../store/useAppStore';
import { borderRadius, buttonLabelAlignment, spacing, typography, useThemeColors } from '../theme/theme';
import { AccountContactSettings } from './AccountContactSettings';
import { PressableScale } from './PressableScale';

export function needsVerification(user: User) {
  return user.emailVerified !== true || (user.phoneVerificationRequired === true && user.phoneVerified !== true);
}

export function VerificationRequired({ user }: { user: User }) {
  const theme = useThemeColors();
  const router = useRouter();
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const email = user.emailVerified !== true;
  const Icon = email ? MailCheck : Smartphone;
  const verify = useCallback(async (resend = false, quiet = false) => {
    const session = getCoolifyToken();
    if (pending.current || !session) return;
    pending.current = true;
    if (!quiet) {
      setBusy(true);
      setError('');
      setFeedback('');
    }
    try {
      if (resend && !await sendCoolifyEmailVerification()) {
        setFeedback('A new link is on its way. Check your inbox and spam folder.');
        return;
      }
      const profile = await restoreCoolifyAccount();
      if (!profile && !getCoolifyToken()) {
        useAppStore.getState().logout();
        return;
      }
      if (session !== getCoolifyToken() || user.id !== profile?.id) return;
      if (isCoolifySessionOffline()) throw new Error('Reconnect to check verification.');
      useAppStore.getState().updateUser(profile);
      if (!quiet && !profile.emailVerified) setFeedback('Still waiting. Open the newest link in your email, then check again.');
      if (!quiet && profile.emailVerified && needsVerification(profile)) setFeedback('Verify the saved number using WhatsApp.');
    } catch (failure) {
      if (!quiet && session === getCoolifyToken()) setError(failure instanceof Error ? failure.message : 'Could not check verification. Try again.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }, [user.id]);
  const refresh = useCallback(() => { void verify(false, true); }, [verify]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
    if (Platform.OS === 'web') window.addEventListener('focus', refresh);
    return () => {
      subscription.remove();
      if (Platform.OS === 'web') window.removeEventListener('focus', refresh);
    };
  }, [refresh]);

  const button = (label: string, action: () => void, primary = false) =>
    <PressableScale accessibilityRole="button" disabled={busy} onPress={action}
      style={[styles.button, { backgroundColor: primary ? theme.action : theme.surface,
        borderColor: primary ? theme.action : theme.borderStrong, opacity: busy ? 0.6 : 1 }]}>
      <Text style={[styles.label, { color: primary ? theme.actionText : theme.text }]}>{label}</Text>
    </PressableScale>;

  return <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}>
    <ScrollView contentContainerStyle={styles.page}>
      <View testID="verify-account" style={[styles.panel, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <View style={styles.brand}>
          <Icon size={25} color={theme.successDark} aria-hidden />
          <Text style={[typography.h2, { color: theme.text }]}>HyGrow</Text>
        </View>
        <Text accessibilityRole="header" style={[styles.heading, { color: theme.text }]}>{email ? 'Verify your email' : 'Verify your phone'}</Text>
        {email ? <>
          <Text selectable style={[styles.address, { color: theme.text }]}>{user.email}</Text>
          <Text style={[typography.body, { color: theme.textSecondary }]}>Open the verification link in your inbox. Come back here to continue to your account.</Text>
        </> : <>
          <Text style={[typography.body, { color: theme.textSecondary }]}>Send the prefilled message from your WhatsApp number to continue.</Text>
          <AccountContactSettings user={user} editingProfile={false} phoneOnly onPhoneVerified={refresh}
            onProfile={profile => { if (profile.id === useAppStore.getState().user?.id) useAppStore.getState().updateUser(profile); }} />
        </>}
        {(error || feedback) ? <Text accessibilityLiveRegion="polite" style={[typography.bodySmall, { color: error ? theme.danger : theme.textSecondary }]}>{error || feedback}</Text> : null}
        {button(busy ? 'Please wait…' : 'Check verification', () => void verify(), true)}
        {email && button('Send a new link', () => void verify(true))}
        <PressableScale accessibilityRole="button" disabled={busy} onPress={() => router.replace('/logout')} style={styles.link}>
          <Text style={[styles.label, { color: theme.accent }]}>Sign out</Text>
        </PressableScale>
      </View>
    </ScrollView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.md },
  panel: { padding: spacing.lg, paddingBottom: spacing.sm, width: '100%', maxWidth: 440, gap: spacing.md, borderWidth: 1, borderRadius: borderRadius.xl },
  brand: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm },
  heading: { ...typography.display, fontSize: 29, lineHeight: 36 },
  address: { ...typography.body, fontWeight: '600' },
  button: { borderWidth: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', padding: spacing.sm, borderRadius: borderRadius.md },
  label: { ...typography.body, ...buttonLabelAlignment, fontWeight: '700' },
  link: { alignItems: 'center', justifyContent: 'center', minHeight: 44 },
});
