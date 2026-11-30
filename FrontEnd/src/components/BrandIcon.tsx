import { Image, type ImageStyle, type StyleProp } from 'react-native';
import { useThemeColors } from '../theme/theme';

const lightIcon = require('../../assets/branding/hygrow-brand-light.png');
const darkIcon = require('../../assets/branding/hygrow-brand-dark.png');

export function BrandIcon({ size, style }: { size: number; style?: StyleProp<ImageStyle> }) {
  const { isDarkMode } = useThemeColors();
  return (
    <Image
      accessible={false}
      source={isDarkMode ? darkIcon : lightIcon}
      resizeMode="contain"
      style={[{ width: size, height: size, borderRadius: Math.round(size / 4) }, style]}
    />
  );
}
