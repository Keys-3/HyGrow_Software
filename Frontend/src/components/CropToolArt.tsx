import { useEffect, useId, useRef, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import Svg, { Circle, Defs, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { useThemeColors } from '../theme/theme';

const viewBox = '0 0 320 164';
const growthPoints = [
  { x: 62, y: 104, peak: 0.23 },
  { x: 157, y: 76, peak: 0.5 },
  { x: 254, y: 38, peak: 0.77 },
];

export const cropToolPalettes = {
  light: {
    scan: { start: '#183F32', end: '#245642', ink: '#D5F2D8', leaf: '#80B98D', field: '#214A39' },
    harvest: { start: '#EDEADD', end: '#DCE8D4', ink: '#315540', leaf: '#729E71', field: '#F6F5E9' },
  },
  dark: {
    scan: { start: '#191919', end: '#303030', ink: '#E4E4E4', leaf: '#80B98D', field: '#272727' },
    harvest: { start: '#242424', end: '#363636', ink: '#E4E4E4', leaf: '#99BE90', field: '#2D2D2D' },
  },
};

type Palette = (typeof cropToolPalettes)['light']['scan'];

export function CropToolArt({ kind, active = true }: { kind: 'scan' | 'harvest'; active?: boolean }) {
  const theme = useThemeColors();
  const reduceMotion = useReducedMotion();
  const id = useId().replace(/[^\w-]/g, '');
  const progress = useRef(new Animated.Value(1)).current;
  const [scale, setScale] = useState(0);
  const palette = cropToolPalettes[theme.isDarkMode ? 'dark' : 'light'][kind];

  useEffect(() => {
    progress.setValue(1);
    if (reduceMotion || !active) return;

    progress.setValue(0);
    const motion = Animated.timing(progress, {
      toValue: 1,
      duration: kind === 'scan' ? 1800 : 2200,
      easing: Easing.inOut(Easing.sin),
      useNativeDriver: Platform.OS !== 'web',
      isInteraction: false,
    });
    motion.start();
    return () => motion.stop();
  }, [active, kind, progress, reduceMotion]);

  return (
    <View style={styles.art} onLayout={({ nativeEvent: { layout } }) => setScale(Math.min(layout.width / 320, layout.height / 164))}
      pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
      <Svg width="100%" height="100%" viewBox={viewBox} fill="none" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={`${id}-leaf`} x1="106" y1="128" x2="210" y2="36" gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={palette.leaf} stopOpacity=".35" />
            <Stop offset="1" stopColor={palette.leaf} />
          </LinearGradient>
        </Defs>
        {kind === 'scan' ? <ScanArt palette={palette} leafId={`${id}-leaf`} /> : <HarvestArt palette={palette} />}
      </Svg>

      {!reduceMotion && active && (kind === 'scan' ? (
        <Animated.View style={[StyleSheet.absoluteFill, {
          opacity: progress.interpolate({ inputRange: [0, 0.16, 0.85, 1], outputRange: [0, 0.9, 0.9, 0] }),
          transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [-36 * scale, 36 * scale] }) }],
        }]}>
          <Svg width="100%" height="100%" viewBox={viewBox}>
            <Rect x="92" y="75" width="136" height="7" rx="3" fill={palette.ink} fillOpacity=".15" />
            <Path d="M92 82h136" stroke={palette.ink} strokeWidth="1.5" />
          </Svg>
        </Animated.View>
      ) : growthPoints.map(({ x, y, peak }) => (
        <Animated.View key={x} style={[StyleSheet.absoluteFill, {
          opacity: progress.interpolate({ inputRange: [0, peak - 0.15, peak, peak + 0.16, 1], outputRange: [0, 0, 0.9, 0, 0] }),
        }]}>
          <Svg width="100%" height="100%" viewBox={viewBox}>
            <Circle cx={x} cy={y} r="13" fill={palette.leaf} fillOpacity=".3" />
            <Circle cx={x} cy={y} r="7" fill={palette.ink} />
          </Svg>
        </Animated.View>
      )))}
    </View>
  );
}

function ScanArt({ palette, leafId }: { palette: Palette; leafId: string }) {
  return (
    <>
      <Path d="M0 30h320M0 56h320M0 82h320M0 108h320M0 134h320M30 0v164M56 0v164M82 0v164M108 0v164M134 0v164M160 0v164M186 0v164M212 0v164M238 0v164M264 0v164M290 0v164"
        stroke={palette.ink} strokeOpacity=".1" />
      <Circle cx="160" cy="82" r="72" stroke={palette.ink} strokeOpacity=".32" strokeDasharray="2 5" />
      <Circle cx="160" cy="82" r="58" fill={palette.field} fillOpacity=".7" stroke={palette.ink} strokeOpacity=".27" />
      <Path d="M111 121c4-45 44-79 97-84-1 50-30 84-78 84-7 0-13 0-19 0Z"
        fill={`url(#${leafId})`} stroke={palette.ink} strokeOpacity=".72" />
      <Path d="M108 126c32-34 58-53 92-79m-63 50-4-24m16 12 30-2m-18-10 2-20m7 15 21-4m-66 45 25 1"
        stroke={palette.ink} strokeOpacity=".62" strokeWidth="1.4" strokeLinecap="round" />
      <Circle cx="173" cy="62" r="7" stroke={palette.ink} strokeOpacity=".9" strokeWidth="1.3" />
      <Circle cx="173" cy="62" r="2.4" fill={palette.ink} />
      <Circle cx="143" cy="106" r="5" stroke={palette.ink} strokeOpacity=".7" />
      <Path d="M92 54V41h14m107 0h15v13M92 109v14h14m107 0h15v-14" stroke={palette.ink} strokeWidth="2" strokeLinecap="round" />
      <Path d="M72 82h9m158 0h9M160 11v9m0 123v9m-48-70h96" stroke={palette.ink} strokeOpacity=".35" strokeLinecap="round" />
      <Circle cx="72" cy="56" r="2" fill={palette.ink} fillOpacity=".52" />
      <Circle cx="249" cy="114" r="2" fill={palette.ink} fillOpacity=".52" />
    </>
  );
}

function HarvestArt({ palette }: { palette: Palette }) {
  return (
    <>
      <Path d="M38 38h244m-244 34h244m-244 34h244m-244 34h244" stroke={palette.ink} strokeOpacity=".16" strokeDasharray="3 6" />
      <Path d="M62 104v31m95-59v59m97-97v97" stroke={palette.ink} strokeOpacity=".24" strokeDasharray="3 5" />
      <Path d="M36 111c12-1 18-4 26-7 34-12 66-14 95-28 40-20 64-16 97-38l25-17"
        stroke={palette.ink} strokeWidth="2.2" strokeLinecap="round" />
      <Path d="M268 22l11-1-3 10" stroke={palette.ink} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      {growthPoints.map(({ x, y }) => <Circle key={x} cx={x} cy={y} r="4.4" fill={palette.field} stroke={palette.ink} strokeWidth="1.5" />)}
      <G fill={palette.leaf} fillOpacity=".65" stroke={palette.ink} strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round">
        <Path d="M62 134v-13m0 6c-5 0-9-3-10-8 6 0 10 3 10 8m0-4c5 0 9-3 10-8-6 0-10 3-10 8" />
        <Path d="M157 134v-27m0 16c-11 0-18-6-19-14 9 0 16 5 19 14m0-8c10 0 17-6 19-14-9 0-16 5-19 14m0-5c-3-6-3-11 0-17 5 5 6 11 0 17" />
        <Path d="M254 134v-44m0 32c-14 0-24-7-26-18 12 1 22 7 26 18m0-9c14 0 24-7 26-18-12 1-22 7-26 18m0-9c-13 0-22-7-23-17 11 0 20 7 23 17m0-8c11 0 19-7 21-17-11 1-18 7-21 17m0-5c-5-7-5-15 0-22 6 6 7 14 0 22" />
      </G>
      <Path d="M51 134h22l-3 13H54zM144 134h26l-4 13h-18zM239 134h30l-4 13h-22z"
        fill={palette.field} stroke={palette.ink} strokeWidth="1.4" strokeLinejoin="round" />
      <Path d="M38 147h244" stroke={palette.ink} strokeOpacity=".43" strokeLinecap="round" />
    </>
  );
}

const styles = StyleSheet.create({
  art: { width: '100%', height: '100%', overflow: 'hidden' },
});
