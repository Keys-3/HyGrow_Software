import { Redirect } from 'expo-router';
import { Platform } from 'react-native';
import { SessionRestoreNotice } from '../src/components/SessionRestoreNotice';
import { DashboardLoadingSkeleton } from '../src/components/DashboardLoadingSkeleton';
import useAuth, { signedInHomePath } from '../src/hooks/useAuth';
import HomeScreen from './home';

export default function Index() {
  const { user, isAuthenticated, authInitialized, authRestoreError, retryAuthRestore } = useAuth();

  if (Platform.OS !== 'web') {
    if (!authInitialized) {
      return authRestoreError ? <SessionRestoreNotice error={authRestoreError} retry={retryAuthRestore} />
        : <DashboardLoadingSkeleton withHeader />;
    }
    if (isAuthenticated && user) return <Redirect href={signedInHomePath(user.role)} />;
    return <Redirect href="/welcome" />;
  }

  return <HomeScreen />;
}
