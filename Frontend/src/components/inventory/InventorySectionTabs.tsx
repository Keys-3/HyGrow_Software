import React from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { Boxes, Store } from 'lucide-react-native';
import { PressableScale } from '../PressableScale';
import { useThemeColors } from '../../theme/theme';
import { inventorySectionHref, type InventorySection } from '../../utils/inventorySections';

type Props = {
  selected: InventorySection;
  availableCount: number;
  listedCount: number;
  onSelect: (section: InventorySection) => void;
};

export function InventorySectionTabs({ selected, availableCount, listedCount, onSelect }: Props) {
  const colors = useThemeColors();
  const tabs = [
    { key: 'available', label: 'Harvested', count: availableCount, Icon: Boxes },
    { key: 'listed', label: 'Selling', count: listedCount, Icon: Store },
  ] as const;
  return <View style={[styles.tabs, { borderColor: colors.border }]} accessibilityLabel="Inventory pages">
    {tabs.map(({ key, label, count, Icon }) => {
      const active = selected === key;
      const color = active ? colors.text : colors.textMuted;
      return <PressableScale key={key} accessibilityRole={Platform.OS === 'web' ? 'link' : 'button'}
        accessibilityLabel={label + ', ' + count + (count === 1 ? ' batch' : ' batches')}
        accessibilityState={{ selected: active }}
        {...(Platform.OS === 'web' ? { href: inventorySectionHref(key), 'aria-current': active ? 'page' : undefined } : {})}
        onPress={event => {
          if (Platform.OS === 'web') {
            const mouse = event as unknown as MouseEvent;
            if (mouse.ctrlKey || mouse.metaKey || mouse.shiftKey || mouse.altKey) return;
            event.preventDefault();
          }
          if (!active) onSelect(key);
        }}
        style={[styles.tab, { borderColor: active ? colors.text : 'transparent' }]}>
        <Icon size={18} color={color} />
        <Text style={[styles.label, { color }]}>{label}</Text>
        <Text style={[styles.count, { color: active ? colors.actionText : color,
          backgroundColor: active ? colors.action : colors.surfaceLight }]}>{count}</Text>
      </PressableScale>;
    })}
  </View>;
}

const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', borderBottomWidth: 1, gap: 12, marginBottom: 18 },
  tab: { flex: 1, maxWidth: 170, minWidth: 0, minHeight: 52, paddingVertical: 10,
    flexDirection: 'row', gap: 7, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 3, marginBottom: -1 },
  count: { fontSize: 12, lineHeight: 16, fontWeight: '700', minWidth: 24, paddingHorizontal: 6,
    paddingVertical: 3, borderRadius: 8, textAlign: 'center', overflow: 'hidden' },
  label: { fontSize: 15, lineHeight: 21, fontWeight: '700', flexShrink: 1 },
});
