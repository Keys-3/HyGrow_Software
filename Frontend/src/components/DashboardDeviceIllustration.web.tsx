import { useState } from 'react';
import { Image, StyleSheet } from 'react-native';
import { Pause, Play } from 'lucide-react-native';
import { useIsFocused } from 'expo-router';
import { useGarden, useGardenMotion } from './useGarden.web';
import type { useThemeColors } from '../theme/theme';

export default function DashboardDeviceIllustration({ width, theme }: {
  theme: ReturnType<typeof useThemeColors>;
  width: number;
  deviceKey: string;
}) {
  const [paused, setPaused] = useState(false);
  const reduced = useGardenMotion();
  const focused = useIsFocused();
  const { canvas, ready } = useGarden(-1, paused || !focused, reduced, true);
  const compact = width < 140;
  return (
    <div data-testid="dashboard-device-illustration" style={{ position: 'relative', flexShrink: 0, width, height: Math.round(width * .73) }}>
      {!ready && <Image source={require('../../assets/images/grow-station.webp')} resizeMode="contain"
        accessibilityLabel="Hydroponic growing station" style={StyleSheet.absoluteFill} />}
      <canvas ref={canvas} role="img" aria-label="Hydroponic garden with recirculating water" aria-hidden={!ready}
        style={{ display: 'block', width: '100%', height: '100%', position: 'absolute', inset: 0, pointerEvents: 'none' }} />
      {ready && !reduced && (
        <button aria-label={paused ? 'Resume garden animation' : 'Pause garden animation'}
          onClick={() => setPaused(value => !value)}
          style={{ display: 'grid', placeItems: 'center', border: 0, borderRadius: '50%', position: 'absolute',
            right: compact ? -6 : 0, bottom: 0, width: compact ? 28 : 34, height: compact ? 28 : 34,
            background: theme.surfaceLight, color: theme.textSecondary, cursor: 'pointer' }}>
          {paused ? <Play size={14} color={theme.text} /> : <Pause size={14} color={theme.text} />}
        </button>
      )}
    </div>
  );
}
