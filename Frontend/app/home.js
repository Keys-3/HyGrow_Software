import { Platform } from 'react-native';
import { Redirect, Stack } from 'expo-router';
import { publicPages } from '../src/utils/publicSeo.mjs';
import { HeroBotanicalVisual } from '../src/components/HeroBotanicalVisual';

export default function HomeRoute() {
  if (Platform.OS !== 'web') return <Redirect href="/" />;
  return <>
    <Stack.Screen options={{ headerShown: false, title: publicPages['/'].title }} />
    <HeroBotanicalVisual />
  </>;
}
