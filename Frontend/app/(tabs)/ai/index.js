import { useMemo } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Link, useRouter } from 'expo-router';
import { ArrowRight, ArrowUpRight, Sparkles } from 'lucide-react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { CropToolArt, cropToolPalettes } from '../../../src/components/CropToolArt';
import { PageScrollView } from '../../../src/components/layout/PageScrollView';
import { PressableScale } from '../../../src/components/PressableScale';
import useAppStore from '../../../src/store/useAppStore';
import { useAccountWorkspace } from '../../../src/components/AccountWorkspace';
import { borderRadius, spacing, typography, useThemeColors } from '../../../src/theme/theme';

const cropTools = [
  { kind: 'scan', feature: 'diseaseDetection', title: 'Disease scan', description: 'Check a crop from a leaf photo.', route: '/(tabs)/ai/disease' },
  { kind: 'harvest', feature: 'yieldPrediction', title: 'Harvest estimate', description: 'Estimate when your crop may be ready.', route: '/(tabs)/ai/yield' },
];

export default function AIToolsScreen() {
  const router = useRouter();
  const workspace = useAccountWorkspace();
  const theme = useThemeColors();
  const { width, height, fontScale = 1 } = useWindowDimensions();
  const tablet = width >= 768 && width <= 1366;
  const tabletPortrait = tablet && height > width;
  const wide = width >= 900 * Math.max(1, fontScale) && !tabletPortrait;
  const styles = useMemo(() => createStyles(theme, wide, tablet, tabletPortrait), [theme, wide, tablet, tabletPortrait]);
  const aiTools = useAppStore(state => state.farmerFeatures?.aiTools);
  const visibleTools = cropTools.filter(tool => aiTools?.[tool.feature] !== false);

  return <PageScrollView testID="ai-tools-page" contentContainerStyle={styles.page}>
    <View style={styles.intro}>
      <Text role="heading" aria-level={1} style={styles.title}>AI Tools</Text>
      <PressableScale accessibilityRole="button" accessibilityLabel="Ask HyGrow" testID="quick-ask"
        activeScale={0.99} style={styles.quickAsk}
        {...(Platform.OS === 'web' && { dataSet: { hygrowPanel: 'true' } })}
        onPress={() => router.push({ pathname: '/(tabs)/ai/ask', params: { compose: '1' } })}>
        <Sparkles color={theme.accent} size={20} strokeWidth={1.8} />
        <Text style={styles.question}>Ask a growing question…</Text>
        <View style={styles.quickArrow}><ArrowUpRight color={theme.accent} size={18} strokeWidth={2} /></View>
      </PressableScale>
    </View>
    {!!workspace?.aiHistory && <View style={styles.history}>
      <Text accessibilityRole="header" style={[styles.cardTitle, { color: theme.isDarkMode ? '#FFFFFF' : theme.text }]}>Saved conversations</Text>
      {workspace.aiHistory.loading && <ActivityIndicator accessibilityLabel="Loading conversations" color={theme.accent} />}
      {!!workspace.aiHistory.error && <PressableScale accessibilityRole="button" onPress={workspace.aiHistory.retry}>
        <Text accessibilityRole="alert" style={styles.question}>{workspace.aiHistory.error} Tap to retry.</Text>
      </PressableScale>}
      {!workspace.aiHistory.loading && !workspace.aiHistory.error && !workspace.aiHistory.conversations.length &&
        <Text style={styles.question}>No saved conversations.</Text>}
      {workspace.aiHistory.conversations.map(conversation => <Link key={conversation.id}
        href={{ pathname: '/ai/ask', params: { conversation: conversation.id } }} asChild>
        <PressableScale accessibilityRole="link" accessibilityLabel={conversation.title} style={styles.savedRow}>
          <Text style={styles.savedLink}>{conversation.title}</Text>
          <ArrowUpRight size={17} color={theme.accent} />
        </PressableScale>
      </Link>)}
    </View>}

    {visibleTools.length > 0 && <View style={styles.grid} testID="crop-tools-panels">
      {visibleTools.map(tool => {
        const palette = cropToolPalettes[theme.isDarkMode ? 'dark' : 'light'][tool.kind];
        const lightText = tool.kind === 'scan' || theme.isDarkMode;
        const textColor = Platform.OS === 'web' ? theme.text : lightText ? '#F2FAF3' : '#17392A';
        const detailColor = Platform.OS === 'web' ? theme.textSecondary : lightText ? '#DFEDE0' : '#345141';
        return <PressableScale key={tool.kind} accessibilityRole="button" accessibilityLabel={tool.title}
          accessibilityHint={tool.description} testID={`crop-tool-${tool.kind}`} activeScale={0.988}
          style={[styles.card, { backgroundColor: palette.start }]}
          {...(Platform.OS === 'web' && { dataSet: { hygrowPanel: 'true' } })} onPress={() => router.push(tool.route)}>
          {Platform.OS !== 'web' && <LinearGradient colors={[palette.start, palette.end]} style={StyleSheet.absoluteFill} pointerEvents="none" />}
          <View style={styles.art} pointerEvents="none"><CropToolArt kind={tool.kind} /></View>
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

const createStyles = (theme, wide, tablet, tabletPortrait) => StyleSheet.create({
  page: { maxWidth: 1320, flexGrow: 1, paddingTop: tablet ? spacing.lg : wide ? spacing.xl : spacing.md,
    paddingBottom: wide || tablet ? spacing.lg : spacing.md,
    gap: wide ? spacing.lg : spacing.md },
  intro: { gap: spacing.md },
  savedRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44,
    paddingHorizontal: spacing.sm, borderRadius: borderRadius.md, backgroundColor: theme.surfaceLight },
  savedLink: { ...typography.body, flex: 1, color: theme.text, textDecorationLine: 'underline', fontWeight: '600' },
  history: { gap: spacing.sm, padding: spacing.md, backgroundColor: theme.surface,
    borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.lg },
  title: { fontFamily: Platform.select({ web: 'Fraunces, Georgia, serif', ios: 'Georgia', android: 'serif' }),
    fontSize: wide ? 48 : tablet ? 42 : 34, lineHeight: wide ? 56 : tablet ? 50 : 42,
    fontWeight: '700', letterSpacing: -0.8, color: theme.text },
  quickAsk: { flexDirection: 'row', alignItems: 'center', alignSelf: 'center', width: '100%', maxWidth: 680,
    gap: spacing.sm, minHeight: wide ? 64 : 52, paddingLeft: spacing.md,
    paddingRight: spacing.sm, paddingVertical: spacing.xs, borderWidth: 1, borderColor: theme.borderStrong,
    borderRadius: borderRadius.lg, backgroundColor: theme.surface },
  question: { ...typography.body, color: theme.textSecondary, flex: 1, minWidth: 0 },
  quickArrow: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.activeTint,
    borderRadius: borderRadius.md },
  grid: { flexGrow: 1, flexDirection: wide ? 'row' : 'column', alignItems: 'stretch', gap: wide ? spacing.lg : tablet ? spacing.md : 12 },
  card: { flex: 1, minWidth: 0, minHeight: tabletPortrait ? 248 : wide ? (tablet ? 330 : 420) : 196,
    borderRadius: wide ? borderRadius.xxl : borderRadius.xl,
    maxHeight: tabletPortrait ? 440 : undefined,
    overflow: 'hidden', justifyContent: tabletPortrait ? 'center' : 'flex-end' },
  art: { position: 'absolute', overflow: 'hidden', ...(tabletPortrait
    ? { left: '41%', right: '10%', top: '8%', bottom: '8%' }
    : wide
    ? { left: '3%', right: '3%', top: '3%', bottom: '22%' }
    : { left: '5%', right: '5%', top: 12, bottom: 82 }) },
  cardBody: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: spacing.sm,
    padding: wide && !tablet ? spacing.xl : tablet ? spacing.lg : spacing.md },
  cardCopy: { flexShrink: 1, maxWidth: tabletPortrait ? '42%' : '86%', gap: spacing.xs },
  cardTitle: { ...typography.h2, fontSize: wide && !tablet ? 32 : tablet ? 28 : 21,
    lineHeight: wide && !tablet ? 38 : tablet ? 34 : 26, fontWeight: '700' },
  description: { ...(wide || tablet ? typography.body : typography.bodySmall) },
  cardArrow: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: borderRadius.full },
});
