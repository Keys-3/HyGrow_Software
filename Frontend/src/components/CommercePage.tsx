import React, { useMemo } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Search, X, Boxes, ShoppingBag, ClipboardList } from 'lucide-react-native';
import { PressableScale } from './PressableScale';
import { borderRadius, spacing, useThemeColors } from '../theme/theme';

type HeaderProps = { title: string; subtitle: string; actionLabel?: string; onAction?: () => void; actionIcon?: React.ReactNode; busy?: boolean; primary?: boolean; children?: React.ReactNode; meta?: string };
export function CommercePageHeader({ title, subtitle, actionLabel, onAction, actionIcon, busy, primary, children, meta }: HeaderProps) {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { width, fontScale = 1 } = useWindowDimensions();
  const compact = width / fontScale < 720;
  const HeaderIcon = title === 'Inventory' ? Boxes : title === 'Orders' ? ClipboardList : ShoppingBag;
  return <View style={[styles.header, compact && styles.headerCompact]}
    {...(Platform.OS === 'web' && { dataSet: { hygrowPanel: 'true' } })}>
    {Platform.OS !== 'web' && <LinearGradient pointerEvents="none" colors={colors.studioPanel} style={StyleSheet.absoluteFill} />}
    <View style={[styles.headerTop, compact && styles.headerStack]}>
      <View style={styles.copy}>
        <View style={styles.titleRow}>
          <View style={styles.iconTile}><HeaderIcon size={24} color={colors.studioAccent} /></View>
          <Text accessibilityRole="header" aria-level={1} style={styles.title}>{title}</Text>
        </View>
        <Text style={styles.subtitle}>{subtitle}</Text>
        {!!meta && <Text style={styles.meta}>{meta}</Text>}
      </View>
      {(children || (actionLabel && onAction)) && <View style={[styles.actions, compact && styles.actionsCompact]}>
        {children}
        {actionLabel && onAction && <PressableScale accessibilityRole="button" accessibilityLabel={actionLabel} disabled={busy} onPress={onAction}
          style={[styles.action, compact && primary && styles.actionFull, primary && { backgroundColor: colors.studioAction, borderColor: colors.studioAction }]}>
          {busy ? <ActivityIndicator size="small" color={primary ? colors.studioActionText : colors.studioAccent} /> : actionIcon}
          <Text style={[styles.actionText, primary && { color: colors.studioActionText }]}>{actionLabel}</Text>
        </PressableScale>}
      </View>}
    </View>
  </View>;
}

type Filter = { key: string; label: string; count?: number };
type ToolbarProps = { search: string; onSearch: (value: string) => void; searchLabel: string; filters: Filter[]; selected: string; onSelect: (key: string) => void; resultLabel: string };
export function CommerceToolbar({ search, onSearch, searchLabel, filters, selected, onSelect, resultLabel }: ToolbarProps) {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { width, fontScale = 1 } = useWindowDimensions();
  const effectiveWidth = width / fontScale;
  const compact = effectiveWidth < 720;
  const perRow = effectiveWidth < 300 ? 2 : compact ? 3 : Math.max(1, filters.length);
  const rows = Array.from({ length: Math.ceil(filters.length / perRow) }, (_, row) => filters.slice(row * perRow, (row + 1) * perRow));
  return <View style={styles.toolbar}>
    <View style={styles.search} {...(Platform.OS === 'web' && { dataSet: { hygrowPanel: 'true' } })}>
      <Search size={18} color={colors.textMuted} />
      <TextInput style={styles.input} value={search} onChangeText={onSearch} placeholder={searchLabel} accessibilityLabel={searchLabel} placeholderTextColor={colors.textMuted} returnKeyType="search" />
      {!!search && <PressableScale accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => onSearch('')} style={styles.clear}><X size={17} color={colors.textMuted} /></PressableScale>}
    </View>
    {rows.map(row => <View key={row[0].key} style={styles.filters}>
      {row.map(filter => <PressableScale key={filter.key} accessibilityRole="button" accessibilityLabel={filter.label + (filter.count === undefined ? '' : ', ' + filter.count)} accessibilityState={{ selected: selected === filter.key }} {...(Platform.OS === 'web' ? { 'aria-pressed': selected === filter.key, dataSet: { hygrowGlassChrome: selected === filter.key ? undefined : 'true' } } : {})} onPress={() => onSelect(filter.key)} style={[styles.filter, compact && styles.filterCompact, selected === filter.key && styles.selectedFilter]}>
        <Text style={[styles.filterText, selected === filter.key && { color: colors.studioActionText }]}>{filter.label}{filter.count === undefined ? '' : ' (' + filter.count + ')'}</Text>
      </PressableScale>)}
    </View>)}
    <Text accessibilityLiveRegion="polite" style={styles.results}>{resultLabel}</Text>
  </View>;
}
const createStyles = (colors: any) => StyleSheet.create({
  header: { backgroundColor: colors.surface, borderWidth: 1, overflow: 'hidden', borderColor: colors.border, borderRadius: colors.isDarkMode ? borderRadius.lg : borderRadius.xxl, padding: spacing.xl, marginBottom: spacing.lg, minWidth: 0, maxWidth: '100%', gap: spacing.md },
  headerCompact: { padding: spacing.md },
  headerTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minWidth: 0 },
  headerStack: { flexDirection: 'column', alignItems: 'stretch' },
  copy: { flexShrink: 1, flexGrow: 1, minWidth: 0, gap: spacing.sm },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minWidth: 0 },
  iconTile: { width: 48, height: 48, borderRadius: 14, backgroundColor: colors.surfaceLight, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  meta: { alignSelf: 'flex-start', fontSize: 12, lineHeight: 18, fontWeight: '600', color: colors.studioAccent, backgroundColor: colors.surfaceLight, paddingHorizontal: 10, paddingVertical: 5, borderRadius: borderRadius.full, overflow: 'hidden' },
  title: { fontSize: 34, lineHeight: 42, fontWeight: '800', letterSpacing: -1.2, color: colors.text, flexShrink: 1 },
  subtitle: { fontSize: 14, lineHeight: 21, color: colors.textSecondary },
  actions: { flexDirection: 'row', alignItems: 'stretch', justifyContent: 'flex-end', gap: spacing.sm, minWidth: 0, maxWidth: '100%' },
  actionsCompact: { justifyContent: 'flex-start' },
  actionFull: { flex: 1 },
  action: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, borderRadius: borderRadius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, paddingHorizontal: spacing.md, paddingVertical: 10, minHeight: 44, minWidth: 0, maxWidth: '100%' },
  actionText: { fontSize: 14, fontWeight: '600', color: colors.text, flexShrink: 1, textAlign: 'center' },
  toolbar: { minWidth: 0, maxWidth: '100%', gap: spacing.sm, marginBottom: spacing.md },
  search: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: borderRadius.md, paddingLeft: spacing.md, paddingRight: 4, minWidth: 0, width: '100%' },
  input: { flex: 1, minWidth: 0, height: 44, fontSize: 14, color: colors.text, paddingVertical: 10 },
  clear: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  filters: { flexDirection: 'row', minWidth: 0, gap: spacing.sm },
  filter: { minHeight: 44, minWidth: 0, flexShrink: 1, justifyContent: 'center', paddingHorizontal: 14, paddingVertical: 10, borderWidth: 1, borderColor: colors.border, borderRadius: borderRadius.md, backgroundColor: colors.surface },
  filterCompact: { flex: 1, paddingHorizontal: 6 },
  selectedFilter: { borderColor: colors.studioAction, backgroundColor: colors.studioAction },
  filterText: { fontSize: 13, fontWeight: '600', textAlign: 'center', color: colors.textSecondary },
  results: { color: colors.textMuted, fontSize: 12, lineHeight: 18 },
});
