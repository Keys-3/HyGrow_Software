import { Fragment, useMemo, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G, Line, Path } from 'react-native-svg';
import { spacing, useThemeColors } from '../theme/theme';
import { buildSensorTrend, sensorTrendPath } from '../utils/sensorTrend';

const HEIGHT = 36;
const INSET = 5;
const numberFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

export default function SensorTrend({ readings, color, unit, compact = false, saved = false, inline = false, plotHeight, captionColor }) {
  const theme = useThemeColors();
  const [plot, setPlot] = useState({ width: 0, height: 0 });
  const trend = useMemo(() => buildSensorTrend(readings), [readings]);
  const { width, height } = plot;
  const windowSeconds = Math.round((trend?.durationMs ?? 0) / 1000);
  const timeLabel = windowSeconds < 60 ? `${Math.max(1, windowSeconds)} sec` :
    windowSeconds < 3600 ? `${Math.floor(windowSeconds / 60)} min` : `${numberFormat.format(windowSeconds / 3600)} hr`;
  const caption = !trend ? 'No recent readings' : trend.count === 1 ? 'Waiting for more readings' : saved ? `Saved · ${timeLabel}` : `Last ${timeLabel}`;
  const minLabel = trend ? numberFormat.format(trend.min) : null;
  const maxLabel = trend ? numberFormat.format(trend.max) : null;
  const spanLabel = minLabel === maxLabel ? minLabel : `${minLabel}–${maxLabel}`;
  const observedRange = trend?.count > 1 ? `${spanLabel}${unit ? ` ${unit}` : ''}` : null;
  // Compact cards can still show the measured range on wider charts.
  const showRange = !compact || (!inline && width >= 224);
  const x = point => INSET + point.x * (width - INSET * 2);
  const y = point => INSET + point.y * (height - INSET * 2);
  const latest = trend?.segments.at(-1)?.at(-1);

  return (
    <View style={[styles.container, compact && styles.compact, inline && styles.inline]}>
      <View style={[styles.plot, { minHeight: plotHeight ?? (compact ? 26 : HEIGHT), maxHeight: plotHeight }]} onLayout={event => {
        const { width, height } = event.nativeEvent.layout;
        setPlot({ width, height });
      }}>
      {trend && width > INSET * 2 && height > INSET * 2 && (
        <Svg width={width} height={height} style={StyleSheet.absoluteFill} aria-hidden={true}>
          <Line x1={INSET} x2={width - INSET} y1={height / 2} y2={height / 2} stroke={theme.borderStrong} strokeDasharray="3 4" />
          <G {...(Platform.OS === 'web' && { className: 'hg-trend-trace' })}>
            {trend.segments.map((points, index) => {
              const first = points[0];
              if (points.length === 1) return <Circle key={index} cx={x(first)} cy={y(first)} r={2} fill={color} />;
              const line = sensorTrendPath(points, width, height, INSET);
              // Close each measured segment independently so missing readings stay blank.
              const area = line + ' L' + x(points.at(-1)) + ' ' + height + ' L' + x(first) + ' ' + height + ' Z';
              return <Fragment key={index}>
                <Path d={area} fill={color} fillOpacity={theme.isDarkMode ? 0.12 : 0.09} />
                <Path d={line} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
              </Fragment>;
            })}
            <Circle cx={x(latest)} cy={y(latest)} r={5} fill={color} fillOpacity={0.2} />
            <Circle cx={x(latest)} cy={y(latest)} r={3.5} fill={color} />
          </G>
        </Svg>
      )}
      </View>
      <View style={styles.captionRow}>
        <Text style={[styles.caption, { color: captionColor ?? theme.textSecondary }]}>{caption}</Text>
        {showRange && observedRange ? <Text style={[styles.caption, { color: captionColor ?? theme.textSecondary }]}>{observedRange}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, paddingTop: spacing.sm, zIndex: 1 },
  compact: { paddingTop: spacing.xs },
  inline: { flex: 1, minWidth: 0, paddingTop: 0, alignSelf: 'stretch' },
  plot: { flexGrow: 1 },
  captionRow: { paddingTop: spacing.xs, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: spacing.sm },
  caption: { fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] },
});
