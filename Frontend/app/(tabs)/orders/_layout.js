import { Stack } from 'expo-router';
import { SCREEN_TRANSITION } from '../../../src/components/transitions/ScreenTransitionProvider';
import useAppStore from '../../../src/store/useAppStore';

export default function OrdersLayout() {
  const uid = useAppStore(state => state.user?.id);
  return <Stack key={uid} screenOptions={{ headerShown: false, animation: 'slide_from_right', animationDuration: SCREEN_TRANSITION.detailPushMs }} />;
}
