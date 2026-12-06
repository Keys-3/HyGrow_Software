import { Stack } from 'expo-router';
import { useState } from 'react';
import { useDetailScreenTransition } from '../../src/components/transitions/ScreenTransitionProvider';
import { AuthEmailContext } from '../../src/components/auth/AuthEmailContext';

export default function AuthLayout() {
  const transition = useDetailScreenTransition();
  const email = useState('');
  return <AuthEmailContext.Provider value={email}>
    <Stack screenOptions={{ headerShown: false, ...transition }} />
  </AuthEmailContext.Provider>;
}
