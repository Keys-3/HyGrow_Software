import { useMemo } from 'react';
import { Platform, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useIsFocused, useRouter } from 'expo-router';
import { ArrowRight, ArrowUpRight, Sparkles } from 'lucide-react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { CropToolArt, cropToolPalettes } from '../../../src/components/CropToolArt';
import { PageScrollView } from '../../../src/components/layout/PageScrollView';
import { PressableScale } from '../../../src/components/PressableScale';
import useAppStore from '../../../src/store/useAppStore';
import { borderRadius, spacing, typography, useThemeColors } from '../../../src/theme/theme';

const cropTools = [
  { kind: 'scan', feature: 'diseaseDetection', title: 'Disease scan', description: 'Check a crop from a leaf photo.', route: '/(tabs)/ai/disease' },
  { kind: 'harvest', feature: 'yieldPrediction', title: 'Harvest estimate', description: 'Estimate when your crop may be ready.', route: '/(tabs)/ai/yield' },
];

export default function AIToolsScreen() {
  const router = useRouter();
  const focused = useIsFocused();
  const theme = useThemeColors();
  const { width } = useWindowDimensions();
  const wide = width >= 900;
  const styles = useMemo(() => createStyles(theme, wide), [theme, wide]);
  const aiTools = useAppStore(state => state.farmerFeatures?.aiTools);
  const visibleTools = cropTools.filter(tool => aiTools?.[tool.feature] !== false);

  return <PageScrollView testID="ai-tools-page" contentContainerStyle={styles.page}>
    <View style={styles.intro}>
      <Text role="heading" aria-level={1} style={styles.title}>AI Tools</Text>
      <PressableScale accessibilityRole="button" accessibilityLabel="Ask HyGrow" testID="quick-ask"
        activeScale={0.99} style={styles.quickAsk}
        onPress={() => router.push({ pathname: '/(tabs)/ai/ask', params: { compose: '1' } })}>
        <Sparkles color={theme.primary} size={20} strokeWidth={1.8} />
        <Text style={styles.question}>Ask a growing question…</Text>
        <View style={styles.quickArrow}><ArrowUpRight color={theme.primary} size={18} strokeWidth={2} /></View>
      </PressableScale>
    </View>

    {visibleTools.length > 0 && <View style={styles.grid} testID="crop-tools-panels">
      {visibleTools.map(tool => {
        const palette = cropToolPalettes[theme.isDarkMode ? 'dark' : 'light'][tool.kind];
        const lightText = tool.kind === 'scan' || theme.isDarkMode;
        const textColor = lightText ? '#F2FAF3' : '#17392A';
        const detailColor = lightText ? '#DFEDE0' : '#345141';
        return <PressableScale key={tool.kind} accessibilityRole="button" accessibilityLabel={tool.title}
          accessibilityHint={tool.description} testID={`crop-tool-${tool.kind}`} activeScale={0.988}
          style={[styles.card, { backgroundColor: palette.start }]} onPress={() => router.push(tool.route)}>
          <LinearGradient colors={[palette.start, palette.end]} style={StyleSheet.absoluteFill} pointerEvents="none" />
          <View style={styles.art} pointerEvents="none"><CropToolArt kind={tool.kind} active={focused} /></View>
          <View style={styles.cardBody} pointerEvents="none">
            <View style={styles.cardCopy}>
              <Text style={[styles.cardTitle, { color: textColor }]}>{tool.title}</Text>
              <Text style={[styles.description, { color: detailColor }]}>{tool.description}</Text>
            </View>
            <View style={[styles.cardArrow, { backgroundColor: lightText ? '#E0F5E329' : '#264B3520' }]}>
              <ArrowRight color={textColor} size={20} strokeWidth={1.8} />
            </View>
          </View>
        </PressableScale>;
      })}
    </View>}
  </PageScrollView>;
}

const createStyles = (theme, wide) => StyleSheet.create({
  page: { maxWidth: 1320, flexGrow: 1, paddingTop: wide ? spacing.xl : spacing.md, paddingBottom: wide ? spacing.lg : spacing.md,
    gap: wide ? spacing.lg : spacing.md },
  intro: { gap: spacing.md },
  title: { fontFamily: Platform.select({ web: 'Fraunces, Georgia, serif', ios: 'Georgia', android: 'serif' }),
    fontSize: wide ? 48 : 34, lineHeight: wide ? 56 : 42, fontWeight: '700', letterSpacing: -0.8, color: theme.text },
  quickAsk: { flexDirection: 'row', alignItems: 'center', alignSelf: 'center', width: '100%', maxWidth: 680,
    gap: spacing.sm, minHeight: wide ? 64 : 52, paddingLeft: spacing.md,
    paddingRight: spacing.sm, paddingVertical: spacing.xs, borderWidth: 1, borderColor: theme.borderStrong,
    borderRadius: borderRadius.lg, backgroundColor: theme.surface },
  question: { ...typography.body, color: theme.textSecondary, flex: 1, minWidth: 0 },
  quickArrow: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.activeTint,
    borderRadius: borderRadius.md },
  grid: { flexGrow: 1, flexDirection: wide ? 'row' : 'column', alignItems: 'stretch', gap: wide ? spacing.lg : 12 },
  card: { flex: 1, minWidth: 0, minHeight: wide ? 420 : 196, borderRadius: wide ? borderRadius.xxl : borderRadius.xl,
    overflow: 'hidden', justifyContent: 'flex-end' },
  art: { position: 'absolute', overflow: 'hidden', ...(wide
    ? { left: '3%', right: '3%', top: '3%', bottom: '22%' }
    : { left: '5%', right: '5%', top: 12, bottom: 82 }) },
  cardBody: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: spacing.sm,
    padding: wide ? spacing.xl : spacing.md },
  cardCopy: { flexShrink: 1, maxWidth: '86%', gap: spacing.xs },
  cardTitle: { ...typography.h2, fontSize: wide ? 32 : 21, lineHeight: wide ? 38 : 26, fontWeight: '700' },
  description: { ...(wide ? typography.body : typography.bodySmall) },
  cardArrow: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: borderRadius.full },
});
