import React, { useMemo } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Search, X, Boxes, ShoppingBag, ClipboardList } from 'lucide-react-native';
import { PressableScale } from './PressableScale';
import { borderRadius, spacing, useThemeColors } from '../theme/theme';

type HeaderProps = { title: string; subtitle: string; actionLabel?: string; onAction?: () => void; actionIcon?: React.ReactNode; busy?: boolean; primary?: boolean; children?: React.ReactNode; meta?: string };
export function CommercePageHeader({ title, subtitle, actionLabel, onAction, actionIcon, busy, primary, children, meta }: HeaderProps) {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const HeaderIcon = title === 'Inventory' ? Boxes : title === 'Orders' ? ClipboardList : ShoppingBag;
  return <View style={[styles.header, { borderTopColor: colors.primary }]}>
    <View style={styles.headerTop}>
      <View style={styles.titleRow}><View style={styles.iconTile}><HeaderIcon size={24} color={colors.accent} /></View><View style={styles.heading}><Text style={styles.eyebrow}>HYGROW COMMERCE</Text><Text accessibilityRole="header" aria-level={1} style={styles.title}>{title}</Text></View></View>
      <View style={styles.actions}>{children}{actionLabel && onAction ? <PressableScale accessibilityRole="button" accessibilityLabel={actionLabel} disabled={busy} onPress={onAction} style={[styles.action, primary && { backgroundColor: colors.primary, borderColor: colors.primary }]}>
        {busy ? <ActivityIndicator size="small" color={primary ? colors.background : colors.primary} /> : actionIcon}
        <Text style={[styles.actionText, primary && { color: colors.background }]}>{actionLabel}</Text>
      </PressableScale> : null}</View>
    </View>
    <View style={styles.headerFoot}><Text style={styles.subtitle}>{subtitle}</Text>{!!meta && <Text style={styles.meta}>{meta}</Text>}</View>
  </View>;
}

type Filter = { key: string; label: string; count?: number };
type ToolbarProps = { search: string; onSearch: (value: string) => void; searchLabel: string; filters: Filter[]; selected: string; onSelect: (key: string) => void; resultLabel: string };
export function CommerceToolbar({ search, onSearch, searchLabel, filters, selected, onSelect, resultLabel }: ToolbarProps) {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return <View style={styles.toolbar}>
    <View style={styles.search}>
      <Search size={18} color={colors.textMuted} />
      <TextInput style={styles.input} value={search} onChangeText={onSearch} placeholder={searchLabel} accessibilityLabel={searchLabel} placeholderTextColor={colors.textMuted} returnKeyType="search" />
      {!!search && <PressableScale accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => onSearch('')} style={styles.clear}><X size={17} color={colors.textMuted} /></PressableScale>}
    </View>
    <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} style={styles.filterScroll} contentContainerStyle={styles.filters}>
      {filters.map(filter => <PressableScale key={filter.key} accessibilityRole="button" accessibilityLabel={filter.label + (filter.count === undefined ? '' : ', ' + filter.count)} accessibilityState={{ selected: selected === filter.key }} {...(Platform.OS === 'web' ? { 'aria-pressed': selected === filter.key } : {})} onPress={() => onSelect(filter.key)} style={[styles.filter, selected === filter.key && styles.selectedFilter]}>
        <Text style={[styles.filterText, selected === filter.key && { color: colors.background }]}>{filter.label}{filter.count === undefined ? '' : ' (' + filter.count + ')'}</Text>
      </PressableScale>)}
    </ScrollView>
    <Text accessibilityLiveRegion="polite" style={styles.results}>{resultLabel}</Text>
  </View>;
}
const createStyles = (colors: any) => StyleSheet.create({
  header: { backgroundColor: colors.surface, borderWidth: 1, borderTopWidth: 3, borderColor: colors.border, borderRadius: borderRadius.lg, padding: spacing.md, marginBottom: spacing.lg, minWidth: 0, maxWidth: '100%', gap: spacing.md },
  headerTop: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.md, minWidth: 0 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, flexGrow: 1, flexShrink: 1, flexBasis: 250, minWidth: 0, maxWidth: '100%' },
  iconTile: { width: 48, height: 48, borderRadius: 14, backgroundColor: colors.surfaceLight, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  eyebrow: { fontSize: 10, lineHeight: 14, fontWeight: '700', letterSpacing: 1.2, color: colors.textMuted },
  headerFoot: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, minWidth: 0 },
  meta: { fontSize: 12, lineHeight: 18, fontWeight: '600', color: colors.accent, backgroundColor: colors.surfaceLight, paddingHorizontal: 10, paddingVertical: 5, borderRadius: borderRadius.full, overflow: 'hidden' },
  heading: { flex: 1, minWidth: 0, gap: 3 },
  title: { fontSize: 28, lineHeight: 34, fontWeight: '800', letterSpacing: -0.6, color: colors.text, flexShrink: 1 },
  subtitle: { fontSize: 14, lineHeight: 21, color: colors.textSecondary, flexGrow: 1, flexShrink: 1, flexBasis: 220, minWidth: 0 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, minWidth: 0, maxWidth: '100%' },
  action: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, borderRadius: borderRadius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, paddingHorizontal: spacing.md, paddingVertical: 10, minHeight: 44, minWidth: 0, maxWidth: '100%' },
  actionText: { fontSize: 14, fontWeight: '600', color: colors.text, flexShrink: 1, textAlign: 'center' },
  toolbar: { minWidth: 0, maxWidth: '100%', gap: spacing.sm, marginBottom: spacing.md },
  search: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: borderRadius.md, paddingLeft: spacing.md, paddingRight: 4, minWidth: 0, width: '100%' },
  input: { flex: 1, minWidth: 0, height: 44, fontSize: 14, color: colors.text, paddingVertical: 10 },
  clear: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  filterScroll: { flexGrow: 0, width: '100%', maxWidth: '100%' },
  filters: { gap: spacing.sm, paddingVertical: 2 },
  filter: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, paddingVertical: 10, borderWidth: 1, borderColor: colors.border, borderRadius: borderRadius.md, backgroundColor: colors.surface },
  selectedFilter: { borderColor: colors.primary, backgroundColor: colors.primary },
  filterText: { fontSize: 13, fontWeight: '600', color: colors.textSecondary },
  results: { color: colors.textMuted, fontSize: 12, lineHeight: 18 },
});
