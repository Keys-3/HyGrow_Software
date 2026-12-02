import { Stack } from 'expo-router';
import { useDetailScreenTransition } from '../../../src/components/transitions/ScreenTransitionProvider';
import useAppStore from '../../../src/store/useAppStore';
import { usesCoolifyAccounts } from '../../../src/services/coolifyAccount';

export default function MarketLayout() {
  const isAuthenticated = useAppStore((state) => state.isAuthenticated);
  const user = useAppStore((state) => state.user);
  const cartOwner = isAuthenticated && (!usesCoolifyAccounts || user?.role === 'customer') ? user?.id : undefined;
  const transition = useDetailScreenTransition();
  return (
    <Stack screenOptions={{ headerShown: false, ...transition }}>
      <Stack.Screen name="index" />
      <Stack.Protected guard={isAuthenticated || usesCoolifyAccounts}>
        <Stack.Screen name="[listingId]" />
      </Stack.Protected>
      <Stack.Protected guard={isAuthenticated && !usesCoolifyAccounts}>
        <Stack.Screen name="contact" />
      </Stack.Protected>
      <Stack.Protected guard={Boolean(cartOwner)}>
        <Stack.Screen name="cart" />
      </Stack.Protected>
    </Stack>
  );
}
