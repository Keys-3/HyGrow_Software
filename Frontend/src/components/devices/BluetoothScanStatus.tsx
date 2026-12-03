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
    <View style={styles.content}>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.indicator}>
        <View style={[styles.outerRing, { borderColor: theme.activeTint }]} />
        {!reduceMotion && (
          <Animated.View style={[styles.ring, {
            borderColor: theme.primary,
            opacity: pulse.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0.45, 0.32, 0] }),
            transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.29] }) }],
          }]} />
        )}
        <View style={[styles.badge, { backgroundColor: theme.activeTint }]}>
          <Bluetooth size={28} color={theme.primary} strokeWidth={1.8} />
        </View>
      </View>
      <Text role="status" accessibilityLiveRegion="polite" style={[styles.label, { color: theme.text }]}>
        {found ? `${found} ${found === 1 ? 'device' : 'devices'} found` : 'Searching for devices…'}
      </Text>
      <Text style={[styles.detail, { color: theme.textSecondary }]}>Keep your device nearby and powered on.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
  indicator: { width: 88, height: 88, alignItems: 'center', justifyContent: 'center' },
  outerRing: { position: 'absolute', top: 2, left: 2, width: 84, height: 84, borderWidth: 2, borderRadius: borderRadius.full },
  badge: { width: 52, height: 52, borderRadius: borderRadius.full, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', top: 10, left: 10, width: 68, height: 68, borderWidth: 2, borderRadius: borderRadius.full },
  label: { ...typography.h3, textAlign: 'center' },
  detail: { ...typography.bodySmall, textAlign: 'center' },
});
