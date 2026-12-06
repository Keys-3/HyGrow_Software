import { Children, type PropsWithChildren } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

type PublicControlGroupProps = PropsWithChildren<{
  label: string;
  style?: StyleProp<ViewStyle>;
  centered?: boolean;
  columns?: number;
  navigation?: boolean;
}>;

export function PublicControlGroup({ children, label, style, centered, columns, navigation }: PublicControlGroupProps) {
  const controls = Children.toArray(children);
  const role = navigation ? 'navigation' : 'group';
  if (!columns) return (
    <View style={[styles.inline, centered && styles.centered, style]} role={role} accessibilityLabel={label}>
      {controls}
    </View>
  );

  const rows = [];
  for (let start = 0; start < controls.length; start += columns) {
    rows.push(controls.slice(start, start + columns));
  }
  const cellWidth = `${100 / columns}%` as const;

  return (
    <View style={[styles.grid, style]} role={role} accessibilityLabel={label}>
      {rows.map((row, rowIndex) => (
        <View key={rowIndex} style={styles.gridRow}>
          {row.map((control, index) => (
            <View key={index} style={[styles.cell, { width: cellWidth }]}>{control}</View>
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'stretch', gap: 8 },
  centered: { justifyContent: 'center' },
  grid: { gap: 8 },
  gridRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'stretch', marginHorizontal: -4 },
  cell: { minWidth: 0, paddingHorizontal: 4 },
});
