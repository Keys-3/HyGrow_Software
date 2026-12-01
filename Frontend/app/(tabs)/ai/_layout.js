import { Stack } from 'expo-router';
import { useDetailScreenTransition } from '../../../src/components/transitions/ScreenTransitionProvider';
import useAppStore from '../../../src/store/useAppStore';

export const unstable_settings = { anchor: 'index' };

export default function AILayout() {
  const uid = useAppStore(state => state.user?.id);
  const transition = useDetailScreenTransition();
  return (
    <Stack
      key={uid}
      screenOptions={{
        headerShown: false,
        gestureEnabled: true,
        contentStyle: { backgroundColor: 'transparent' },
        ...transition,
      }}
    />
  );
}

