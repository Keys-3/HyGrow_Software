import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Line, Rect, Text as SvgText } from 'react-native-svg';
import { spacing, typography, useThemeColors } from '../theme/theme';

const minuteTime = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const secondTime = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });

export default function ChartWidget({ title, points, endTime, minHeight, color }) {
  const theme = useThemeColors();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [plot, setPlot] = useState({ width: 0, height: 0 });
  const { width, height } = plot;
  const values = points.flatMap(({ value }) => value === null ? [] : [value]);
  const observedMin = Math.min(...values);
  const observedMax = Math.max(...values);
  const margin = observedMin === observedMax ? Math.max(Math.abs(observedMin) * 0.2, 1) : 0;
  const min = observedMin - margin;
  const max = observedMax + margin;
  const start = points[0]?.timeMs;
  const duration = points.length ? points.at(-1).timeMs - start : 0;
  const left = values.length ? 12 + Math.max(min.toFixed(1).length, max.toFixed(1).length) * 7 : 41;
  const right = 14;
  const top = 28;
  const bottom = height - 26;
  const plotWidth = Math.max(0, width - left - right);
  const xAt = fraction => left + fraction * plotWidth;
  const barWidth = Math.max(2, Math.min(12, plotWidth / Math.max(1, points.length) * 0.58));
  const ticks = !Number.isFinite(endTime) ? [] : duration === 0 ? [0.5] : width < 220 ? [0, 1] : [0, 0.5, 1];
  const formatTime = duration < 120_000 ? secondTime : minuteTime;

  return (
    <View style={styles.container}>
      <Text accessibilityRole="header" style={styles.title}>{title}</Text>
      {!values.length ? (
        <View style={[styles.empty, { minHeight }]}>
          <Text style={styles.emptyText}>Waiting for sensor readings</Text>
        </View>
      ) : (
        <LinearGradient
          colors={theme.isDarkMode
            ? ['#222628', '#191C1E']
            : ['rgba(156, 175, 136, 0.24)', 'rgba(187, 201, 168, 0.08)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[styles.graphFrame, { minHeight }]}
          onLayout={event => {
            const { width, height } = event.nativeEvent.layout;
            setPlot({ width, height });
          }}
        >
          {plotWidth > 0 && height >= minHeight && <Svg width={width} height={height} style={StyleSheet.absoluteFill} aria-hidden={true}>
            {[0, 1, 2, 3, 4].map(i => {
              const y = top + (bottom - top) * i / 4;
              return <Line key={i} x1={left} x2={width - right} y1={y} y2={y} stroke={theme.border} />;
            })}
            {points.map(({ timeMs, value }, i) => {
              if (value === null) return null;
              const x = xAt(duration > 0 ? (timeMs - start) / duration : 0.5);
              const barHeight = Math.max((value - min) / (max - min) * (bottom - top), 4);
              return <Rect key={i} x={x - barWidth / 2} y={bottom - barHeight}
                width={barWidth} height={barHeight} fill={color || theme.primary} rx={Math.min(3, barWidth / 2)} />;
            })}
            <SvgText x={left - 8} y={top + 4} textAnchor="end" fill={theme.textSecondary} fontSize="11">{max.toFixed(1)}</SvgText>
            <SvgText x={left - 8} y={bottom + 3} textAnchor="end" fill={theme.textSecondary} fontSize="11">{min.toFixed(1)}</SvgText>
            {ticks.map(fraction => (
              <SvgText
                key={fraction}
                x={xAt(fraction)}
                y={height - 6}
                fill={theme.textSecondary}
                fontSize="12"
                textAnchor={fraction === 0 ? 'start' : fraction === 1 ? 'end' : 'middle'}
              >
                {formatTime.format(endTime - (1 - fraction) * duration)}
              </SvgText>
            ))}
          </Svg>}
        </LinearGradient>
      )}
    </View>
  );
}

const createStyles = theme => StyleSheet.create({
  container: { flexGrow: 1, minWidth: 0 },
  graphFrame: {
    alignSelf: 'stretch',
    flexGrow: 1,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.border,
    overflow: 'hidden',
  },
  title: { ...typography.h3, marginBottom: spacing.sm, color: theme.text },
  empty: { alignItems: 'center', justifyContent: 'center' },
  emptyText: { ...typography.body, color: theme.textSecondary },
});
