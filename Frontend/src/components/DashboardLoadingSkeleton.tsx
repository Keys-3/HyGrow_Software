import { Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { borderRadius, spacing, useThemeColors } from '../theme/theme';
import { BrandIcon } from './BrandIcon';
import SkeletonLoader from './SkeletonLoader';

export function DashboardLoadingSkeleton({ withHeader = false }: { withHeader?: boolean }) {
  const theme = useThemeColors('dashboard');
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const columns = width - 2 * spacing.md >= 280 * Math.max(fontScale, 1) + spacing.sm ? 2 : 1;
  const serif = Platform.select({ web: 'Fraunces, Georgia, serif', ios: 'Georgia', android: 'serif' });

  return (
    <View testID="dashboard-loading-skeleton" accessibilityLabel="Loading dashboard" accessibilityState={{ busy: true }}
      style={[styles.page, { backgroundColor: theme.background, paddingLeft: insets.left, paddingRight: insets.right }]}>
      {withHeader && <View style={[styles.header, { paddingTop: Math.max(insets.top, spacing.sm), backgroundColor: theme.surface, borderColor: theme.border }]}>
        <SkeletonLoader width={44} height={44} radius={borderRadius.md} />
        <View style={styles.brand}>
          <BrandIcon size={24} />
          <Text style={[styles.brandName, { color: theme.text }]}>HYGROW</Text>
        </View>
        <SkeletonLoader width={44} height={44} radius={borderRadius.md} />
      </View>}
      <ScrollView showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}>
        <SkeletonLoader width={128} height={22} radius={borderRadius.full} />
        <Text accessibilityRole="header" style={[styles.title, { color: theme.text, fontFamily: serif }]}>Dashboard</Text>
        <View style={[styles.device, { backgroundColor: theme.surface, borderColor: theme.borderStrong }]}>
          <SkeletonLoader width="34%" height={16} />
          <SkeletonLoader width="66%" height={32} />
          <SkeletonLoader width="46%" height={18} />
        </View>
        <Text accessibilityRole="header" style={[styles.section, { color: theme.text }]}>Sensor readings</Text>
        {Array.from({ length: 6 / columns }, (_, row) => (
          <View key={row} style={styles.row}>
            {Array.from({ length: columns }, (_, column) => (
              <View key={column} style={styles.card}><SkeletonLoader height={94} radius={borderRadius.lg} /></View>
            ))}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.md, paddingBottom: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth },
  brand: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  brandName: { fontSize: 18, fontWeight: '800' },
  content: { width: '100%', maxWidth: 580, alignSelf: 'center', paddingTop: spacing.sm, paddingHorizontal: spacing.md, gap: spacing.sm },
  title: { fontSize: 36, lineHeight: 42, fontWeight: '700' },
  device: { padding: spacing.md, gap: spacing.sm, borderRadius: borderRadius.xl, borderWidth: 1 },
  section: { fontSize: 21, fontWeight: '700', marginTop: spacing.xs },
  row: { flexDirection: 'row', gap: spacing.sm },
  card: { flex: 1, minWidth: 0 },
});
