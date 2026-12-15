import { Platform, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G, Path } from 'react-native-svg';
import { PressableScale } from './PressableScale';
import { borderRadius, spacing, typography, useThemeColors } from '../theme/theme';
import { plantTrendDistribution } from '../utils/plantTrendDistribution';

export function TrendChartPicker({ value, onChange }) {
  const theme = useThemeColors();
  return <View style={styles.chartTypeRow} accessibilityLabel="Chart type">
    {['line', 'pie'].map(type => <PressableScale key={type} accessibilityRole="button"
      accessibilityState={{ selected: value === type }}
      {...(Platform.OS === 'web' && { 'aria-pressed': value === type })}
      onPress={() => onChange(type)}
      style={[styles.chartTypeButton, { backgroundColor: theme.surfaceLight, borderColor: value === type ? theme.accent : theme.border }]}>
      <Text style={[styles.controlLabel, { color: value === type ? theme.accent : theme.text }]}>
        {type === 'line' ? 'Line chart' : 'Pie chart'}
      </Text>
    </PressableScale>)}
  </View>;
}

export function TrendPie({ points, label, rangeFor, testID, minHeight }) {
  const theme = useThemeColors();
  const counts = plantTrendDistribution(points, rangeFor);
  const segments = [
    { count: counts.within, label: 'Within target', color: theme.successDark },
    { count: counts.below, label: 'Below target', color: theme.warningDark },
    { count: counts.above, label: 'Above target', color: theme.danger },
    { count: counts.unclassified, label: 'No target recorded', color: theme.textMuted },
  ].filter(segment => segment.count);
  const total = segments.reduce((sum, segment) => sum + segment.count, 0);
  if (!total) return <Text style={[typography.body, { color: theme.textSecondary, paddingVertical: spacing.xl }]}>
    No measured {label} readings in this period.
  </Text>;
  const edge = angle => [80 + 76 * Math.sin(angle), 80 - 76 * Math.cos(angle)].join(' ');
  let angle = 0;
  return <View style={[styles.layout, { minHeight }]} testID={testID}>
    <Svg width={160} height={160} viewBox="0 0 160 160"
      {...(Platform.OS === 'web' ? { 'aria-hidden': true } : { accessible: false })}>
      <G {...(Platform.OS === 'web' && { className: 'hg-trend-pie' })}>
        {segments.map(({ count, color, label }) => {
          if (count === total) return <Circle key={label} cx={80} cy={80} r={76} fill={color} />;
          const start = angle;
          angle += count / total * 2 * Math.PI;
          const path = 'M80 80 L' + edge(start) + ' A76 76 0 ' + Number(count > total / 2) + ' 1 ' + edge(angle) + ' Z';
          return <Path key={label} d={path} fill={color} stroke={theme.background} strokeWidth={1.5} />;
        })}
      </G>
    </Svg>
    <View style={styles.legend}>
      <Text style={[typography.body, { color: theme.text }]}>{total} plotted {total === 1 ? 'reading' : 'readings'}</Text>
      {segments.map(({ count, color, label }) => <View key={label} style={styles.legendRow}>
        <View style={[styles.swatch, { backgroundColor: color }]} />
        <Text style={[typography.bodySmall, { color: theme.textSecondary, flexShrink: 1 }]}>
          {label} · {count} ({(count / total * 100).toLocaleString(undefined, { maximumFractionDigits: 1 })}%)
        </Text>
      </View>)}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  chartTypeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  chartTypeButton: { minHeight: 44, minWidth: 96, maxWidth: '100%', paddingHorizontal: spacing.sm,
    justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderRadius: borderRadius.sm },
  controlLabel: { ...typography.bodySmall, flexShrink: 1, fontWeight: '600' },
  layout: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: spacing.md, paddingVertical: spacing.md },
  legend: { gap: spacing.xs, maxWidth: '100%', minWidth: 0 },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  swatch: { width: 10, height: 10, borderRadius: 5 },
});

