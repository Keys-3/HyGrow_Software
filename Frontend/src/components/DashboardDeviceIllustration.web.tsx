import { Image, StyleSheet } from 'react-native';
import { useIsFocused } from 'expo-router';
import { useGarden, useGardenMotion } from './useGarden.web';
import type { useThemeColors } from '../theme/theme';

export default function DashboardDeviceIllustration({ width }: {
  theme: ReturnType<typeof useThemeColors>;
  width: number;
  deviceKey: string;
}) {
  const reduced = useGardenMotion();
  const focused = useIsFocused();
  const { canvas, ready } = useGarden(-1, !focused, reduced, true);
  return (
    <div data-testid="dashboard-device-illustration" style={{ position: 'relative', flexShrink: 0, width, height: Math.round(width * .73) }}>
      {!ready && <Image source={require('../../assets/images/grow-station.webp')} resizeMode="contain"
        accessibilityLabel="Hydroponic growing station" style={StyleSheet.absoluteFill} />}
      <canvas ref={canvas} role="img" aria-label="Hydroponic garden with recirculating water" aria-hidden={!ready}
        style={{ display: 'block', width: '100%', height: '100%', position: 'absolute', inset: 0, pointerEvents: 'none' }} />
    </div>
  );
}
