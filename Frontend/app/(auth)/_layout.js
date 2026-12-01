import { Stack } from 'expo-router';
import { useDetailScreenTransition } from '../../src/components/transitions/ScreenTransitionProvider';

export default function AuthLayout() {
  const transition = useDetailScreenTransition();
  return <Stack screenOptions={{ headerShown: false, ...transition }} />;
}
