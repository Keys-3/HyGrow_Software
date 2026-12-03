import { useEffect, useState } from 'react';
import { Animated, AppState, Easing, Platform, StyleSheet, View } from 'react-native';
import { useIsFocused } from 'expo-router';
import { useReducedMotion } from 'react-native-reanimated';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import type { useThemeColors } from '../theme/theme';

const LEAVES = [
  { x: 60, angles: ['0deg', '-5deg', '0deg', '4deg', '0deg'] },
  { x: 120, angles: ['2deg', '0deg', '-4deg', '0deg', '2deg'] },
  { x: 180, angles: ['0deg', '3deg', '0deg', '-5deg', '0deg'] },
];
const CYCLE = [0, 0.25, 0.5, 0.75, 1];
const RIPPLE = 'M0 11q9-5 18 0t18 0 18 0 18 0 18 0 18 0 18 0 18 0 18 0 18 0 18 0 18 0';
const BUBBLES = [
  { x: 28, size: 4, timing: [0, 0.1, 0.30, 0.48, 1] },
  { x: 101, size: 3, timing: [0, 0.49, 0.69, 0.88, 1] },
  { x: 116, size: 4, timing: [0, 0.57, 0.75, 0.96, 1] },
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
  const [phase] = useState(() => new Animated.Value(0));

  useEffect(() => {
    phase.setValue(0);
    if (!isFocused || reduceMotion) return;

    // One loop drives every part of the illustration without re-rendering the Dashboard.
    let motion: Animated.CompositeAnimation | undefined;
    function syncMotion(active: boolean) {
      if (!active) {
        motion?.stop();
        motion = undefined;
      } else if (!motion) {
        phase.setValue(0);
        motion = Animated.loop(Animated.timing(phase, {
          toValue: 1, duration: 6400, easing: Easing.linear,
          useNativeDriver: Platform.OS !== 'web', isInteraction: false,
        }));
        motion.start();
      }
    }
    syncMotion(!AppState.currentState || AppState.currentState === 'active');
    const subscription = AppState.addEventListener('change', state => syncMotion(state === 'active'));
    return () => {
      subscription.remove();
      motion?.stop();
    };
  }, [isFocused, reduceMotion, phase, deviceKey]);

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
        <Path d="M26 54a92 92 0 0 1 188 0" stroke={theme.primary} strokeOpacity=".38" strokeWidth="1.4" />
        <Path d="M28 61v9m184-9v9" stroke={theme.primary} strokeOpacity=".38" strokeWidth="1.4" strokeLinecap="round" />
        <Path d="M37 147h166" stroke={theme.borderStrong} strokeWidth="1.4" strokeLinecap="round" />
        <Path d="M41 128v-20m158 22v-22" stroke={theme.textMuted} strokeWidth="1.6" />
        <Path d="M44 110h152" stroke={theme.borderStrong} strokeWidth="2" strokeLinecap="round" />
        <Rect x="18" y="87" width="204" height="20" rx="5" fill={theme.surfaceLight} stroke={theme.textSecondary} strokeWidth="1.7" />
        <Path d="M26 100h188" stroke={theme.textSecondary} strokeOpacity=".35" strokeLinecap="round" />
        <Circle cx="27" cy="94" r="1.7" fill={theme.textMuted} />
        <Circle cx="213" cy="94" r="1.7" fill={theme.textMuted} />
        <Rect x="46" y="117" width="148" height="30" rx="7" fill={theme.infoLight} stroke={theme.secondary} strokeWidth="1.7" />
      </Svg>
      <View style={[styles.water, { left: 48 * scale, top: 119 * scale, width: 144 * scale,
        height: 26 * scale, borderRadius: 5 * scale }]}>
        <Animated.View style={[styles.wave, {
          transform: [{ translateX: phase.interpolate({ inputRange: [0, 1], outputRange: [-36 * scale, 0] }) }],
        }]}>
          <Svg width={216 * scale} height={26 * scale} viewBox="0 0 216 26">
            <Path d={RIPPLE + 'V26H0Z'} fill={theme.secondary} fillOpacity=".22" />
          </Svg>
        </Animated.View>
        <Animated.View testID="dashboard-device-water-wave" style={[styles.wave, {
          transform: [{ translateX: phase.interpolate({ inputRange: [0, 1], outputRange: [0, -72 * scale] }) }],
        }]}>
          <Svg width={216 * scale} height={26 * scale} viewBox="0 0 216 26">
            <Path d={RIPPLE + 'V26H0Z'} fill={theme.info} fillOpacity=".18" />
            <Path d={RIPPLE} stroke={theme.secondary} strokeWidth="1.7" />
          </Svg>
        </Animated.View>
        {BUBBLES.map(({ x, size, timing }) => (
          <Animated.View key={x} style={[styles.bubble, {
            left: x * scale, bottom: 2 * scale, width: size * scale, height: size * scale,
            borderRadius: size * scale, borderColor: theme.secondary,
            opacity: phase.interpolate({ inputRange: timing, outputRange: [0, 0, 0.7, 0, 0] }),
            transform: [{ translateY: phase.interpolate({ inputRange: timing,
              outputRange: [0, 0, -6 * scale, -15 * scale, -15 * scale] }) }],
          }]} />
        ))}
      </View>
      {LEAVES.map(({ x, angles }, index) => (
        <Animated.View
          key={x}
          testID={`dashboard-device-leaf-${index}`}
          style={[styles.pivot, {
            left: x * scale,
            top: 92 * scale,
            transform: [{ rotate: phase.interpolate({ inputRange: CYCLE, outputRange: angles }) }],
          }]}
        >
          <Svg width={54 * scale} height={54 * scale} viewBox="0 0 54 54" style={{ position: 'absolute', left: -27 * scale, top: -50 * scale }}>
            <Path d="M27 32C13 32 6 23 6 10c13-1 21 7 21 22Zm0-5C42 27 48 18 48 7c-13-1-21 8-21 20Z"
              fill={theme.primary} fillOpacity=".13" stroke={theme.primary} strokeWidth="2" strokeLinejoin="round" />
            <Path d="M27 50V24" stroke={theme.primary} strokeWidth="2" strokeLinecap="round" />
            <Path d="m27 32-14-15m14 10 14-13" stroke={theme.primary} strokeOpacity=".53" strokeWidth="1.25" strokeLinecap="round" />
          </Svg>
        </Animated.View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  pivot: { position: 'absolute', width: 0, height: 0, overflow: 'visible' },
  water: { position: 'absolute', overflow: 'hidden' },
  wave: { position: 'absolute', left: 0, top: 0 },
  bubble: { position: 'absolute', borderWidth: StyleSheet.hairlineWidth },
});
