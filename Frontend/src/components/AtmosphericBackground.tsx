import { Platform, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useThemeColors } from '../theme/theme';

export default function AtmosphericBackground() {
  const theme = useThemeColors();

  return (
    <View pointerEvents="none" aria-hidden style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}
      {...(Platform.OS === 'web' && { dataSet: { hygrowWorkspace: 'true' } })}>
      {Platform.OS !== 'web' && <LinearGradient
        colors={theme.globalBackground}
        style={StyleSheet.absoluteFill}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
      />}
    </View>
  );
}
