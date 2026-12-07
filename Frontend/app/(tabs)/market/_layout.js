import { Stack } from 'expo-router';
import { useDetailScreenTransition } from '../../../src/components/transitions/ScreenTransitionProvider';
import useAppStore from '../../../src/store/useAppStore';

export default function MarketLayout() {
  const isAuthenticated = useAppStore((state) => state.isAuthenticated);
  const user = useAppStore((state) => state.user);
  const cartOwner = isAuthenticated && (user?.role === 'customer') ? user?.id : undefined;
  const transition = useDetailScreenTransition();
  return (
    <Stack screenOptions={{ headerShown: false, ...transition, contentStyle: { backgroundColor: 'transparent' } }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="[listingId]" />
      <Stack.Protected guard={Boolean(cartOwner)}>
        <Stack.Screen name="cart" />
      </Stack.Protected>
    </Stack>
  );
}
