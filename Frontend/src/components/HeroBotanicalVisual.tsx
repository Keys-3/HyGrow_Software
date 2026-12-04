import { Animated, View, Text, StyleSheet, Platform, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, {
  Circle,
  Path,
  Defs,
  LinearGradient as SvgGradient,
  Stop,
  G,
} from 'react-native-svg';
import { Activity, Droplets, Zap, Wind } from 'lucide-react-native';
import { useIllustrationProgress } from '../hooks/useIllustrationProgress';
import { useThemeColors } from '../theme/theme';

export function HeroBotanicalVisual() {
  const theme = useThemeColors();
  const { width } = useWindowDimensions();
  const isSmall = width < 440;
  const svgSize = isSmall ? Math.max(260, Math.min(width - 56, 320)) : 360;
  const styles = createStyles(theme, isSmall);
  const orbit = useIllustrationProgress({ duration: 4800, loop: true });
  return (
    <View style={styles.container}>
      <LinearGradient
        colors={theme.isDarkMode
          ? ['rgba(16, 185, 129, 0)', 'rgba(16, 185, 129, 0)']
          : ['rgba(156, 175, 136, 0.28)', 'rgba(247, 245, 239, 0.5)']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        pointerEvents="none"
        style={StyleSheet.absoluteFill}
      />
      {/* Background SVG Grid & Orbital Geometry */}
      <View style={styles.svgWrapper}>
        <Svg width={svgSize} height={svgSize} viewBox="0 0 360 360" fill="none">
          <Defs>
            <SvgGradient id="emeraldGlow" x1="0%" y1="0%" x2="100%" y2="100%">
              <Stop offset="0%" stopColor={theme.primary} stopOpacity="0.8" />
              <Stop offset="100%" stopColor={theme.adapt('#0A4D3C', theme.secondaryDark)} stopOpacity="0.1" />
            </SvgGradient>
            <SvgGradient id="ringGrad" x1="0%" y1="100%" x2="100%" y2="0%">
              <Stop offset="0%" stopColor={theme.primary} stopOpacity="0.4" />
              <Stop offset="50%" stopColor={theme.primaryLight} stopOpacity="0.8" />
              <Stop offset="100%" stopColor={theme.adapt('#0A4D3C', theme.secondaryDark)} stopOpacity="0.1" />
            </SvgGradient>
            <SvgGradient id="coreGlow" x1="0%" y1="0%" x2="100%" y2="100%">
              <Stop offset="0%" stopColor={theme.primaryLight} stopOpacity="0.9" />
              <Stop offset="50%" stopColor={theme.primary} stopOpacity="0.5" />
              <Stop offset="100%" stopColor={theme.adapt('#064E3B', theme.secondaryDark)} stopOpacity="0" />
            </SvgGradient>
          </Defs>

          {/* Outer Orbital Rings */}
          <Circle
            cx="180"
            cy="180"
            r="160"
            stroke={theme.adapt('rgba(16, 185, 129, 0.12)', theme.primaryGlow)}
            strokeWidth="1"
            strokeDasharray="4 8"
          />
          <Circle
            cx="180"
            cy="180"
            r="135"
            stroke="url(#ringGrad)"
            strokeWidth="1.5"
            strokeDasharray="180 120"
          />
          <Circle
            cx="180"
            cy="180"
            r="105"
            stroke={theme.adapt('rgba(16, 185, 129, 0.2)', theme.primaryGlow)}
            strokeWidth="1"
          />

          {/* Organic Radial Geometry Lines */}
          <G opacity="0.4">
            <Path
              d="M180 20 L180 340"
              stroke={theme.adapt('rgba(52, 211, 153, 0.15)', theme.borderStrong)}
              strokeWidth="1"
            />
            <Path
              d="M20 180 L340 180"
              stroke={theme.adapt('rgba(52, 211, 153, 0.15)', theme.borderStrong)}
              strokeWidth="1"
            />
            <Path
              d="M67 67 L293 293"
              stroke={theme.adapt('rgba(52, 211, 153, 0.12)', theme.border)}
              strokeWidth="1"
            />
            <Path
              d="M67 293 L293 67"
              stroke={theme.adapt('rgba(52, 211, 153, 0.12)', theme.border)}
              strokeWidth="1"
            />
          </G>

          {/* Botanical Hydroponic Stem Vector */}
          <Path
            d="M180 260 C180 210, 160 190, 140 170 C120 150, 130 110, 180 90 C230 110, 240 150, 220 170 C200 190, 180 210, 180 260 Z"
            fill="url(#coreGlow)"
            stroke={theme.primary}
            strokeWidth="1.5"
          />

          {/* Nutrient Flow Spirals */}
          <Path
            d="M180 120 C160 140, 165 170, 180 190 C195 210, 190 230, 180 245"
            stroke={theme.primaryLight}
            strokeWidth="2"
            strokeLinecap="round"
            fill="none"
          />

          {/* Core Concentric Node */}
          <Circle cx="180" cy="180" r="28" fill={theme.surfaceMuted} stroke={theme.primary} strokeWidth="2" />
          <Circle cx="180" cy="180" r="14" fill={theme.primary} opacity="0.9" />
          <Circle cx="180" cy="180" r="6" fill="#FFFFFF" />

          {/* Satellite Sensor Dots */}
          <Circle cx="115" cy="100" r="4" fill={theme.primaryLight} />
          <Circle cx="245" cy="100" r="4" fill={theme.primaryLight} />
          <Circle cx="90" cy="210" r="3.5" fill={theme.primary} />
          <Circle cx="270" cy="210" r="3.5" fill={theme.primary} />
        </Svg>
        <Animated.View aria-hidden pointerEvents="none" testID="home-botanical-orbit"
          style={[StyleSheet.absoluteFill, {
            opacity: orbit.interpolate({ inputRange: [0, 0.24, 0.78, 1], outputRange: [0.35, 1, 1, 0.35] }),
            transform: [{ rotate: orbit.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }],
          }]}>
          <Svg width={svgSize} height={svgSize} viewBox="0 0 360 360" fill="none">
            <Path d="M157 47q11-2 23-2" stroke={theme.primary} strokeOpacity=".58" strokeWidth="2" strokeLinecap="round" />
            <Circle cx="180" cy="45" r="7" fill={theme.primary} fillOpacity=".23" />
            <Circle cx="180" cy="45" r="3" fill={theme.primary} />
          </Svg>
        </Animated.View>
      </View>

      {/* Floating Telemetry Chips */}
      {/* Dissolved solids */}
      <View style={[styles.floatingCard, styles.cardTopRight]}>
        <View style={styles.cardHeaderRow}>
          <View style={[styles.dotCircle, { backgroundColor: theme.success }]} />
          <Text style={styles.cardBadge}>WATER QUALITY</Text>
        </View>
        <View style={styles.cardValueRow}>
          <Zap size={13} color={theme.primary} />
          <Text style={styles.cardValueText}>Dissolved solids</Text>
        </View>
        <Text style={styles.cardSubText}>TDS sensor</Text>
      </View>

      {/* 2. Left: Root Zone pH */}
      <View style={[styles.floatingCard, styles.cardLeft]}>
        <View style={styles.cardHeaderRow}>
          <View style={[styles.dotCircle, { backgroundColor: '#38BDF8' }]} />
          <Text style={styles.cardBadge}>ROOT ZONE</Text>
        </View>
        <View style={styles.cardValueRow}>
          <Droplets size={13} color="#38BDF8" />
          <Text style={styles.cardValueText}>Acidity</Text>
        </View>
        <Text style={styles.cardSubText}>pH sensor</Text>
      </View>

      {/* 3. Bottom Right: Closed-Loop Pump State */}
      <View style={[styles.floatingCard, styles.cardBottomRight]}>
        <View style={styles.cardHeaderRow}>
          <Activity size={11} color={theme.primary} />
          <Text style={styles.cardBadge}>RESERVOIR</Text>
        </View>
        <View style={styles.cardValueRow}>
          <Activity size={13} color={theme.primary} />
          <Text style={styles.cardValueText}>Water temperature</Text>
        </View>
        <Text style={styles.cardSubText}>Temperature probe</Text>
      </View>

      {/* 4. Bottom Left: VPD & Transpiration */}
      <View style={[styles.floatingCard, styles.cardBottomLeft]}>
        <View style={styles.cardHeaderRow}>
          <Wind size={11} color={theme.sensor.vpd} />
          <Text style={styles.cardBadge}>ATMOSPHERIC</Text>
        </View>
        <View style={styles.cardValueRow}>
          <Text style={styles.cardValueText}>Air conditions</Text>
        </View>
        <Text style={styles.cardSubText}>Temperature & humidity</Text>
      </View>
    </View>
  );
}

const createStyles = (theme: any, isSmall: boolean) => StyleSheet.create({
  container: {
    width: '100%',
    maxWidth: 420,
    height: isSmall ? 330 : 400,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    marginVertical: 12,
    borderRadius: isSmall ? 18 : 24,
    borderWidth: 1,
    borderColor: theme.border,
    overflow: 'hidden',
    ...Platform.select({
      web: { boxShadow: `0 16px 40px ${theme.adapt('rgba(0, 0, 0, 0.26)', 'rgba(10, 77, 60, 0.12)')}` },
    }),
  },
  svgWrapper: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  floatingCard: {
    position: 'absolute',
    backgroundColor: theme.surfaceGlass,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 12,
    paddingHorizontal: isSmall ? 9 : 12,
    paddingVertical: isSmall ? 6 : 8,
    minWidth: isSmall ? 104 : 125,
    ...Platform.select({
      web: {
        backdropFilter: 'blur(12px)',
        boxShadow: '0 8px 24px rgba(0, 0, 0, 0.35), 0 0 16px rgba(16, 185, 129, 0.12)',
      },
      default: {
        shadowColor: '#10B981',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.25,
        shadowRadius: 10,
        elevation: 6,
      },
    }),
  },
  cardTopRight: {
    top: isSmall ? 8 : 16,
    right: isSmall ? 8 : 12,
  },
  cardLeft: {
    top: isSmall ? 90 : 110,
    left: isSmall ? 6 : 8,
  },
  cardBottomRight: {
    bottom: isSmall ? 12 : 24,
    right: isSmall ? 8 : 16,
  },
  cardBottomLeft: {
    bottom: isSmall ? 20 : 40,
    left: isSmall ? 6 : 14,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 2,
  },
  dotCircle: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  cardBadge: {
    fontSize: isSmall ? 8 : 9,
    fontWeight: '800',
    letterSpacing: 0.5,
    color: theme.adapt('#9CB0A2', theme.textSecondary),
    textTransform: 'uppercase',
  },
  cardValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginVertical: 1,
  },
  cardValueText: {
    fontSize: isSmall ? 12 : 14,
    fontWeight: '800',
    color: theme.adapt('#F8FAF8', theme.text),
    letterSpacing: -0.2,
  },
  cardSubText: {
    fontSize: isSmall ? 9 : 10,
    color: theme.textMuted,
    fontWeight: '500',
  },
});

