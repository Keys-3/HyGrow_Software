import { Stack } from 'expo-router';
import { useDetailScreenTransition } from '../../../src/components/transitions/ScreenTransitionProvider';
import useAppStore from '../../../src/store/useAppStore';
import { useAccountWorkspace } from '../../../src/components/AccountWorkspace';
import { CloudMarketCartProvider } from '../../../src/components/MarketCart';

export default function MarketLayout() {
  const isAuthenticated = useAppStore((state) => state.isAuthenticated);
  const user = useAppStore((state) => state.user);
  const workspace = useAccountWorkspace();
  const accountId = user?.role === 'admin' && workspace?.account.role === 'customer' ? workspace.account.id : undefined;
  // Keep the route mounted while the admin's selected account is restored.
  const canUseCart = !isAuthenticated || user?.role === 'customer' || user?.role === 'admin';
  const transition = useDetailScreenTransition();
  const screens = (
    <Stack screenOptions={{ headerShown: false, ...transition, contentStyle: { backgroundColor: 'transparent' } }}>
      <Stack.Screen name="index" dangerouslySingular />
      <Stack.Screen name="[listingId]" />
      <Stack.Protected guard={canUseCart}>
        <Stack.Screen name="cart" dangerouslySingular />
      </Stack.Protected>
    </Stack>
  );
  return accountId ? <CloudMarketCartProvider key={accountId} customerId={accountId} delegated>{screens}</CloudMarketCartProvider> : screens;
}
