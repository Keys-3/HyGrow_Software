import { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, StyleSheet, View } from 'react-native';
import { useIsFocused } from 'expo-router';
import { useReducedMotion } from 'react-native-reanimated';
import Svg, { Path, Rect } from 'react-native-svg';
import type { useThemeColors } from '../theme/theme';

const LEAVES = [
  { x: 60, angles: ['-4deg', '0deg', '5deg'] },
  { x: 120, angles: ['-3deg', '0deg', '4deg'] },
  { x: 180, angles: ['-5deg', '0deg', '3deg'] },
];

export default function DashboardDeviceIllustration({ theme, width, deviceKey }: {
  theme: ReturnType<typeof useThemeColors>;
  width: number;
  deviceKey: string;
}) {
  const scale = width / 240;
  const height = 158 * scale;
  const isFocused = useIsFocused();
  const reduceMotion = useReducedMotion();
  const sway = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    sway.setValue(0);
    if (!isFocused || reduceMotion) return;
    const timing = (toValue: number, duration: number) => Animated.timing(sway, {
      toValue,
      duration,
      easing: Easing.inOut(Easing.sin),
      useNativeDriver: Platform.OS !== 'web',
      isInteraction: false,
    });
    const motion = Animated.sequence([timing(1, 1100), timing(-1, 1800), timing(0, 1100)]);
    motion.start();
    return () => motion.stop();
  }, [isFocused, reduceMotion, sway, deviceKey]);

  return (
    <View
      style={{ width, height }}
      testID="dashboard-device-illustration"
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      aria-hidden
    >
      <Svg width={width} height={height} viewBox="0 0 240 158" fill="none">
        <Path d="M26 54a92 92 0 0 1 188 0" stroke={theme.primary} strokeOpacity=".45" strokeWidth="1.4" />
        <Path d="M37 147h166" stroke={theme.borderStrong} strokeWidth="1.4" strokeLinecap="round" />
        <Rect x="18" y="87" width="204" height="20" rx="5" fill={theme.surfaceLight} stroke={theme.textSecondary} strokeWidth="1.7" />
        <Path d="M41 128v-20m158 22v-22" stroke={theme.textMuted} strokeWidth="1.6" />
        <Rect x="46" y="117" width="148" height="30" rx="7" fill={theme.infoLight} stroke={theme.secondary} strokeWidth="1.7" />
        <Path d="M50 131c14-8 25 7 41 0s27 7 42 0 28 7 54-2" stroke={theme.secondary} strokeWidth="1.8" strokeLinecap="round" />
      </Svg>
      {LEAVES.map(({ x, angles }, index) => (
        <Animated.View
          key={x}
          testID={`dashboard-device-leaf-${index}`}
          style={[styles.pivot, {
            left: x * scale,
            top: 92 * scale,
            transform: [{ rotate: sway.interpolate({ inputRange: [-1, 0, 1], outputRange: angles }) }],
          }]}
        >
          <Svg width={54 * scale} height={54 * scale} viewBox="0 0 54 54" style={{ position: 'absolute', left: -27 * scale, top: -50 * scale }}>
            <Path d="M27 50V24m0 8c-14 0-21-9-21-22 13-1 21 7 21 22m0-5c15 0 21-9 21-20-13-1-21 8-21 20" fill="none" stroke={theme.primary} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </Svg>
        </Animated.View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  pivot: { position: 'absolute', width: 0, height: 0, overflow: 'visible' },
});
