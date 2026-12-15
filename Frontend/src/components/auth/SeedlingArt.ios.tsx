import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useIsFocused } from 'expo-router';
import { useReducedMotion } from 'react-native-reanimated';
import { useThemeColors } from '../../theme/theme';
import AuthArtDOM from './AuthArtDOM';
import SeedlingVector, { type ArtVariant } from './SeedlingVector';

function ActiveArt({ variant }: { variant: ArtVariant }) {
  const { isDarkMode } = useThemeColors();
  const reduceMotion = useReducedMotion();
  const [rendered, setRendered] = useState<ArtVariant | null>(null);
  const ready = rendered === variant;
  const onStatus = useCallback(async (scene: ArtVariant, visible: boolean) => {
    setRendered(visible ? scene : null);
  }, []);

  return <View pointerEvents="none" aria-hidden style={StyleSheet.absoluteFill}>
    {!ready && <SeedlingVector variant={variant} />}
    <View style={[StyleSheet.absoluteFill, { opacity: ready ? 1 : 0 }]}>
      <AuthArtDOM variant={variant} isDarkMode={isDarkMode} reduceMotion={reduceMotion} onStatus={onStatus}
        dom={{
          scrollEnabled: false, bounces: false, contentInsetAdjustmentBehavior: 'never',
          style: { flex: 1, backgroundColor: 'transparent' },
        }} />
    </View>
  </View>;
}

export default function SeedlingArt({ variant = 'seedling' }: { variant?: ArtVariant }) {
  // Release the WebView and its graphics context when another auth route takes focus.
  const focused = useIsFocused();
  return focused ? <ActiveArt variant={variant} /> : <SeedlingVector variant={variant} />;
}
