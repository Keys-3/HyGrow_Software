import { Stack } from 'expo-router';
import { useDetailScreenTransition } from '../../../src/components/transitions/ScreenTransitionProvider';
import useAppStore from '../../../src/store/useAppStore';

export default function MarketLayout() {
  const isAuthenticated = useAppStore((state) => state.isAuthenticated);
  const user = useAppStore((state) => state.user);
  const canUseCart = !isAuthenticated || user?.role === 'customer';
  const transition = useDetailScreenTransition();
  return (
    <Stack screenOptions={{ headerShown: false, ...transition, contentStyle: { backgroundColor: 'transparent' } }}>
      <Stack.Screen name="index" dangerouslySingular />
      <Stack.Screen name="[listingId]" />
      <Stack.Protected guard={canUseCart}>
        <Stack.Screen name="cart" dangerouslySingular />
      </Stack.Protected>
    </Stack>
  );
}
