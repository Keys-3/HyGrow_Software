import React from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { Boxes, Store } from 'lucide-react-native';
import { PressableScale } from '../PressableScale';
import { borderRadius, spacing, useThemeColors } from '../../theme/theme';
import { inventorySectionHref, type InventorySection } from '../../utils/inventorySections';
export function InventorySectionTabs({ selected, availableCount, listedCount, onSelect }: { selected: InventorySection; availableCount: number; listedCount: number; onSelect: (section: InventorySection) => void }) {
  const colors = useThemeColors();
  return <View style={styles.tabs} accessibilityLabel="Inventory pages">
    {([{ key: 'available', label: 'Available stock', detail: 'Not listed yet', count: availableCount, Icon: Boxes }, { key: 'listed', label: 'Listed items', detail: 'On Marketplace', count: listedCount, Icon: Store }] as const).map(({ key, label, detail, count, Icon }) => {
      const active = selected === key;
      return <PressableScale key={key} accessibilityRole={Platform.OS === 'web' ? 'link' : 'button'} accessibilityLabel={label + ', ' + count + (count === 1 ? ' batch' : ' batches')} accessibilityState={{ selected: active }} {...(Platform.OS === 'web' ? { href: inventorySectionHref(key), 'aria-current': active ? 'page' : undefined, dataSet: { hygrowPanel: 'true' } } : {})} onPress={event => {
        if (Platform.OS === 'web') { const mouse = event as unknown as MouseEvent; if (mouse.ctrlKey || mouse.metaKey || mouse.shiftKey || mouse.altKey) return; event.preventDefault(); }
        onSelect(key);
      }} style={[styles.tab, { backgroundColor: active ? colors.surfaceLight : colors.surface, borderColor: active ? colors.primary : colors.border }]}>
        <View style={styles.top}><Icon size={20} color={active ? colors.primary : colors.textMuted} /><Text style={[styles.count, { color: colors.text, backgroundColor: colors.background }]}>{count}</Text></View>
        <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
        <Text style={[styles.detail, { color: colors.textSecondary }]}>{detail}</Text>
      </PressableScale>;
    })}
  </View>;
}
const styles = StyleSheet.create({
 tabs: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.lg, minWidth: 0, maxWidth: '100%' },
 tab: { flex: 1, minWidth: 0, borderWidth: 1, borderRadius: borderRadius.lg, padding: 14, minHeight: 118, gap: 5 },
 top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 4 },
 count: { fontSize: 12, fontWeight: '700', minWidth: 26, paddingHorizontal: 7, paddingVertical: 4, borderRadius: borderRadius.sm, textAlign: 'center' },
 label: { fontSize: 16, lineHeight: 22, fontWeight: '700', flexShrink: 1 },
 detail: { fontSize: 12, lineHeight: 17, flexShrink: 1 },
});
