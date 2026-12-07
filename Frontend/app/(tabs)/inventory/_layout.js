import { Stack } from 'expo-router';
import { Platform } from 'react-native';
import { useDetailScreenTransition } from '../../../src/components/transitions/ScreenTransitionProvider';

export default function InventoryLayout() {
  const transition = useDetailScreenTransition();
  return <Stack screenOptions={{ headerShown: false, ...transition, ...(Platform.OS === 'web' && { contentStyle: { backgroundColor: 'transparent' } }) }} />;
}
