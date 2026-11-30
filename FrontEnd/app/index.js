import { Redirect } from 'expo-router';
import { Platform } from 'react-native';
import { SessionRestoreNotice } from '../src/components/SessionRestoreNotice';
import useAuth, { signedInHomePath } from '../src/hooks/useAuth';
import HomeScreen from './home';

export default function Index() {
  const { user, isAuthenticated, authInitialized, authRestoreError, retryAuthRestore } = useAuth();

  if (Platform.OS !== 'web') {
    if (!authInitialized) {
      return <SessionRestoreNotice error={authRestoreError} retry={retryAuthRestore} />;
    }
    if (isAuthenticated && user) return <Redirect href={signedInHomePath(user.role)} />;
  }

  return <HomeScreen />;
}
