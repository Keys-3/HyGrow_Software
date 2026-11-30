import { Stack } from 'expo-router';
import { useReducedMotion } from 'react-native-reanimated';
import { SCREEN_TRANSITION } from '../../../src/components/transitions/ScreenTransitionProvider';
import useAppStore from '../../../src/store/useAppStore';
import { usesCoolifyAccounts } from '../../../src/services/coolifyAccount';

export default function MarketLayout() {
  const isAuthenticated = useAppStore((state) => state.isAuthenticated);
  const reduceMotion = useReducedMotion();
  return (
    <Stack screenOptions={{ headerShown: false, animation: reduceMotion ? 'none' : 'slide_from_right', animationDuration: SCREEN_TRANSITION.detailPushMs }}>
      <Stack.Screen name="index" />
      <Stack.Protected guard={isAuthenticated || usesCoolifyAccounts}>
        <Stack.Screen name="[listingId]" />
      </Stack.Protected>
      <Stack.Protected guard={isAuthenticated && !usesCoolifyAccounts}>
        <Stack.Screen name="contact" />
      </Stack.Protected>
    </Stack>
  );
}
