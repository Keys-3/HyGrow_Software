/**
 * Farm Help — Dashboard Stack Layout
 */

import { Stack } from 'expo-router';
import { useDetailScreenTransition } from '../../../src/components/transitions/ScreenTransitionProvider';

export default function DashboardLayout() {
  const transition = useDetailScreenTransition();
  
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: 'transparent' },
        ...transition,
      }}
    />
  );
}
