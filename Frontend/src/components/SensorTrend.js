import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { spacing, useThemeColors } from '../theme/theme';
import { buildSensorTrend, sensorTrendPath } from '../utils/sensorTrend';

const HEIGHT = 36;
const INSET = 5;
const numberFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

export default function SensorTrend({ readings, color, unit, compact = false, plotHeight }) {
  const theme = useThemeColors();
  const [plot, setPlot] = useState({ width: 0, height: 0 });
  const trend = useMemo(() => buildSensorTrend(readings), [readings]);
  const { width, height } = plot;
  const windowSeconds = Math.round((trend?.durationMs ?? 0) / 1000);
  const timeLabel = windowSeconds < 60 ? `${Math.max(1, windowSeconds)} sec` :
    windowSeconds < 3600 ? `${Math.floor(windowSeconds / 60)} min` : `${numberFormat.format(windowSeconds / 3600)} hr`;
  const caption = !trend ? 'No recent readings' : trend.count === 1 ? 'Waiting for more readings' : `Last ${timeLabel}`;
  const minLabel = trend ? numberFormat.format(trend.min) : null;
  const maxLabel = trend ? numberFormat.format(trend.max) : null;
  const spanLabel = minLabel === maxLabel ? minLabel : `${minLabel}–${maxLabel}`;
  const observedRange = trend?.count > 1 ? `${spanLabel}${unit ? ` ${unit}` : ''}` : null;
  const x = point => INSET + point.x * (width - INSET * 2);
  const y = point => INSET + point.y * (height - INSET * 2);
  const latest = trend?.segments.at(-1)?.at(-1);

  return (
    <View style={[styles.container, compact && styles.compact]}>
      <View style={[styles.plot, { minHeight: plotHeight ?? (compact ? 26 : HEIGHT), maxHeight: plotHeight ?? 104 }]} onLayout={event => {
        const { width, height } = event.nativeEvent.layout;
        setPlot({ width, height });
      }}>
      {trend && width > INSET * 2 && height > INSET * 2 && (
        <Svg width={width} height={height} style={StyleSheet.absoluteFill} aria-hidden={true}>
          <Line x1={INSET} x2={width - INSET} y1={height / 2} y2={height / 2} stroke={theme.borderStrong} strokeDasharray="3 4" />
          {trend.segments.map((points, index) => points.length > 1 ? (
            <Path key={index} d={sensorTrendPath(points, width, height, INSET)} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
          ) : (
            <Circle key={index} cx={x(points[0])} cy={y(points[0])} r={2} fill={color} />
          ))}
          <Circle cx={x(latest)} cy={y(latest)} r={3.5} fill={color} />
        </Svg>
      )}
      </View>
      <View style={styles.captionRow}>
        <Text style={[styles.caption, { color: theme.textSecondary }]}>{caption}</Text>
        {!compact && observedRange ? <Text style={[styles.caption, { color: theme.textSecondary }]}>{observedRange}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, paddingTop: spacing.sm, zIndex: 1 },
  compact: { paddingTop: spacing.xs },
  plot: { flexGrow: 1 },
  captionRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: spacing.sm },
  caption: { fontSize: 12, fontVariant: ['tabular-nums'] },
});
