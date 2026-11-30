import { useEffect, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, Text, View } from 'react-native';
import { Bluetooth } from 'lucide-react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { borderRadius, spacing, typography, useThemeColors } from '../../theme/theme';

export function BluetoothScanStatus({ found }: { found: number }) {
  const theme = useThemeColors();
  const reduceMotion = useReducedMotion();
  const [pulse] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (reduceMotion) return;

    const animation = Animated.loop(Animated.timing(pulse, {
      toValue: 1,
      duration: 1600,
      easing: Easing.out(Easing.quad),
      useNativeDriver: Platform.OS !== 'web',
      isInteraction: false,
    }));
    animation.start();
    return () => animation.stop();
  }, [pulse, reduceMotion]);

  return (
    <View style={[styles.row, { backgroundColor: theme.surfaceLight, borderColor: theme.border }]}>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.indicator}>
        {!reduceMotion && (
          <Animated.View style={[styles.ring, {
            borderColor: theme.primary,
            opacity: pulse.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0.45, 0.32, 0] }),
            transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.29] }) }],
          }]} />
        )}
        <View style={[styles.badge, { backgroundColor: theme.activeTint }]}>
          <Bluetooth size={17} color={theme.primary} strokeWidth={1.8} />
        </View>
      </View>
      <Text role="status" accessibilityLiveRegion="polite" style={[styles.label, { color: theme.text }]}>
        {found ? `${found} ${found === 1 ? 'device' : 'devices'} found` : 'Searching…'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm,
    borderRadius: borderRadius.lg, borderWidth: 1 },
  indicator: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  badge: { width: 34, height: 34, borderRadius: borderRadius.full, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', top: 5, left: 5, width: 34, height: 34, borderWidth: 1, borderRadius: borderRadius.full },
  label: { ...typography.bodySmall, fontWeight: '700', flexShrink: 1 },
});
