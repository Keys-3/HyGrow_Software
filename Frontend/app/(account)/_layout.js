import { Redirect, Stack, usePathname } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SessionRestoreNotice } from '../../src/components/SessionRestoreNotice';
import useAuth from '../../src/hooks/useAuth';
import { useThemeColors } from '../../src/theme/theme';

export default function AccountLayout() {
  const { user, isAuthenticated, authInitialized, authRestoreError, retryAuthRestore } = useAuth();
  const path = usePathname();
  const theme = useThemeColors();

  if (!authInitialized) return <SessionRestoreNotice error={authRestoreError} retry={retryAuthRestore} />;
  if (!isAuthenticated) return <Redirect href="/login" />;
  if (path === '/customization' && user?.role !== 'farmer' && user?.role !== 'admin') return <Redirect href="/settings" />;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.background } }} />
    </SafeAreaView>
  );
}
