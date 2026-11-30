import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { auth } from '../firebase';
import PressableScale from '../src/components/PressableScale';
import useAuth from '../src/hooks/useAuth';
import { usesCoolifyAccounts, getCoolifySessionUid } from '../src/services/coolifyAccount';
import { borderRadius, spacing, useThemeColors } from '../src/theme/theme';

export default function LogoutScreen() {
  const router = useRouter();
  const { logout } = useAuth();
  const theme = useThemeColors();
  const pending = useRef(null);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    pending.current ??= (usesCoolifyAccounts ? Promise.resolve() : auth.authStateReady()).then(async () => {
      await logout();
      if (usesCoolifyAccounts ? getCoolifySessionUid() : auth.currentUser) throw new Error('Sign-out did not complete.');
    });
    pending.current.then(() => {
      if (active) router.replace('/');
    }, () => {
      if (active) setFailed(true);
    });
    return () => { active = false; };
  }, [attempt, logout, router]);

  return (
    <View style={[styles.page, { backgroundColor: theme.background }]}>
      {failed ? (
        <>
          <Text accessibilityRole="alert" style={{ color: theme.text }}>Could not sign out. Try again.</Text>
          <PressableScale accessibilityRole="button" style={[styles.button, { backgroundColor: theme.action }]} onPress={() => {
            pending.current = null;
            setFailed(false);
            setAttempt(value => value + 1);
          }}>
            <Text style={{ color: theme.actionText }}>Retry sign-out</Text>
          </PressableScale>
        </>
      ) : (
        <>
          <ActivityIndicator color={theme.primary} />
          <Text accessibilityLiveRegion="polite" style={{ color: theme.text }}>Signing out…</Text>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg, gap: spacing.md },
  button: { padding: spacing.md, borderRadius: borderRadius.md, minHeight: 44, justifyContent: 'center' },
});
