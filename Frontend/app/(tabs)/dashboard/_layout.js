/**
 * Farm Help — Dashboard Stack Layout
 */

import { Stack } from 'expo-router';
import { Platform } from 'react-native';
import { useThemeColors } from '../../../src/theme/theme';
import { useDetailScreenTransition } from '../../../src/components/transitions/ScreenTransitionProvider';

export default function DashboardLayout() {
  const themeColors = useThemeColors();
  const transition = useDetailScreenTransition();
  
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: Platform.OS === 'web' ? 'transparent' : themeColors.background },
        ...transition,
      }}
    />
  );
}
