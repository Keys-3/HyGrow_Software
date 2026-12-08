import { Image, StyleSheet, View } from 'react-native';
import { Sprout } from 'lucide-react-native';
import { borderRadius, useThemeColors } from '../theme/theme';
import { getCropImage } from '../utils/cropImages';

export function DeviceCropPhoto({ crop, wide = false, large = false }: {
  crop?: string | null;
  wide?: boolean;
  large?: boolean;
}) {
  const theme = useThemeColors();
  const image = crop ? getCropImage(crop) : undefined;
  const size = wide ? 88 : 76;
  return <View style={[styles.frame, { backgroundColor: theme.activeTint },
    large ? styles.large : { width: size, height: size }]}>
    {image ? <Image source={image} accessibilityLabel={`${crop} reference photo`} resizeMode="cover" style={styles.image} />
      : <Sprout size={large ? 56 : 30} color={theme.accent} />}
  </View>;
}

const styles = StyleSheet.create({
  frame: { alignItems: 'center', justifyContent: 'center', borderRadius: borderRadius.lg, overflow: 'hidden' },
  image: { width: '100%', height: '100%' },
  large: { width: '100%', height: 196 },
});
