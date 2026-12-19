import { Redirect, Stack, usePathname } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SessionRestoreNotice } from '../../src/components/SessionRestoreNotice';
import useAuth from '../../src/hooks/useAuth';
import { needsVerification, VerificationRequired } from '../../src/components/VerificationRequired';

export default function AccountLayout() {
  const { user, isAuthenticated, authInitialized, authRestoreError, retryAuthRestore } = useAuth();
  const path = usePathname();

  if (!authInitialized) return <SessionRestoreNotice error={authRestoreError} retry={retryAuthRestore} />;
  if (!isAuthenticated) return <Redirect href="/login" />;
  if (needsVerification(user)) return <VerificationRequired user={user} key={user.id} />;
  if (path === '/customization' && user?.role !== 'farmer' && user?.role !== 'admin') return <Redirect href="/settings" />;

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: 'transparent' } }} />
    </SafeAreaView>
  );
}
