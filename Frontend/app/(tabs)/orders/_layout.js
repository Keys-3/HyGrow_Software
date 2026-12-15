import { Stack } from 'expo-router';
import { useDetailScreenTransition } from '../../../src/components/transitions/ScreenTransitionProvider';
import useAppStore from '../../../src/store/useAppStore';

export default function OrdersLayout() {
  const uid = useAppStore(state => state.user?.id);
  const signedIn = useAppStore(state => state.isAuthenticated);
  const transition = useDetailScreenTransition();
  return <Stack key={uid} screenOptions={{ headerShown: false, ...transition, contentStyle: { backgroundColor: 'transparent' } }}>
    <Stack.Screen name="index" />
    <Stack.Protected guard={signedIn && !!uid}>
      <Stack.Screen name="[orderId]" />
    </Stack.Protected>
  </Stack>;
}
