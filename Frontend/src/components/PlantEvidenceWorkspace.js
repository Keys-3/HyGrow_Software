import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { ArrowLeft, CalendarDays, Check, ChevronDown, ChevronRight, Cloud, CloudOff, Download, Droplet, Droplets, ImageOff, MapPin, Plus, Sprout, StickyNote, Sun, Thermometer, ThermometerSnow, Waves, Wind, X, Zap } from 'lucide-react-native';
import Svg, { Circle, G, Line, Path, Text as SvgText } from 'react-native-svg';

import { PressableScale } from './PressableScale';
import SafeImage from './SafeImage';
import useSensorData from '../hooks/useSensorData';
import { borderRadius, buttonLabelAlignment, shadows, spacing, typography, useThemeColors } from '../theme/theme';
import { deviceCropTargetsAt, getFarmDateString, getPlantTargets, targetStatus } from '../utils/plantThresholds';
import { getEffectiveSetTelemetry } from '../utils/sensorSets';
import { getCropImage } from '../utils/cropImages';
import { estimateCropStage } from '../utils/cropStages';
import { SENSOR_CONFIG } from '../utils/constants';
import { SENSOR_CHANNELS } from '../utils/sensorPreferences';
import { alertEligible, shouldBreakTelemetryTrend } from '../utils/telemetry';
import { findTrendPointAtX, smoothTrendPath } from '../utils/sensorTrend';
import { plantTrendPoints } from '../utils/plantTrendPoints';
import { plantTrendDistribution } from '../utils/plantTrendDistribution';
import { createFarmDayStart, nextCalendarDay } from '../utils/plantLogWindow';

export const EVIDENCE_PERIODS = [
  { id: '7d', label: 'Last 7 days', compactLabel: '7 days' },
  { id: '30d', label: 'Last 30 days', compactLabel: '30 days' },
  { id: '90d', label: 'Last 90 days', compactLabel: '90 days' },
  { id: '180d', label: 'Last 6 months', compactLabel: '6 months' },
  { id: '365d', label: 'All records', compactLabel: 'All records' },
  { id: 'live', label: 'Recent device readings', compactLabel: 'Recent readings' },
];

const dateLabel = date => new Date(date + 'T12:00:00Z').toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
const readingDateLabel = date => new Date(date + 'T12:00:00Z').toLocaleDateString(undefined, {
  month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
});
const formatReading = (value, metric) => Number.isFinite(value)
  ? value.toFixed(metric.decimals) + (metric.unit ? ' ' + metric.unit : '')
  : '—';

const metricIcons = {
  ph: Droplet, temperature: Thermometer, tds: Zap, humidity: Droplets, vpd: Cloud,
  waterLevel: Waves, lightIntensity: Sun, waterTemp: ThermometerSnow, co2: Wind,
};
const metricLabel = metric => SENSOR_CHANNELS[metric.key] ?? metric.short;
const dayMetricGap = spacing.sm;

function DayReadingGrid({ readings, values, styles, theme }) {
  const { width, fontScale } = useWindowDimensions();
  const [measuredWidth, setMeasuredWidth] = useState(0);
  const phone = width < 600;
  const minimumWidth = (phone ? 110 : 174) * Math.max(1, fontScale || 1);
  const availableWidth = measuredWidth || Math.max(0, width - (phone ? 88 : 196));
  const capacity = Math.max(1, Math.min(phone ? 2 : 7, Math.floor((availableWidth + dayMetricGap) / (minimumWidth + dayMetricGap))));
  const rowCount = Math.ceil(readings.length / capacity);
  const countPerRow = Math.floor(readings.length / rowCount);
  const extraTiles = readings.length % rowCount;

  return <View style={styles.dayMetrics} testID="plant-day-readings" onLayout={event => setMeasuredWidth(Math.floor(event.nativeEvent.layout.width))}>
    {Array.from({ length: rowCount }, (_, row) => {
      const start = row * countPerRow + Math.min(row, extraTiles);
      const count = countPerRow + Number(row < extraTiles);
      return <View key={row} style={styles.dayMetricRow}>
        {readings.slice(start, start + count).map(item => {
          const Icon = metricIcons[item.key] ?? Thermometer;
          const color = SENSOR_CONFIG[item.key]?.color ?? theme.accent;
          return <View key={item.key} testID={'plant-day-reading-' + item.key} style={[styles.dayMetric, phone && styles.dayMetricPhone]}>
            <View style={styles.dayMetricHeading}>
              <View style={styles.dayMetricIcon} aria-hidden><Icon size={17} color={color} /></View>
              <Text style={styles.dayMetricLabel}>{metricLabel(item)}</Text>
            </View>
            <Text style={[styles.dayMetricValue, phone && styles.dayMetricValuePhone]}>
              {values[item.key].toFixed(item.decimals)}{item.unit ? <Text style={styles.dayMetricUnit}>{' ' + item.unit}</Text> : null}
            </Text>
          </View>;
        })}
      </View>;
    })}
  </View>;
}

function getStageLabel(plant, date, timeZone, log) {
  const plantingDate = plant.plantingDate?.slice(0, 10);
  const day = date || (plant.endedAt ? getFarmDateString(new Date(plant.endedAt), timeZone) : getFarmDateString(new Date(), timeZone));
  const estimate = estimateCropStage({ crop: plant.name, plantingDate, date: day, expectedDays: plant.expectedDays ?? plant.harvestCycleDays });
  if (log?.stage) {
    const stageDay = log.stageDay ?? estimate?.day;
    const stage = log.stage + (log.stageSource === 'estimated' ? ' (estimated)' : '');
    return stageDay ? `Day ${stageDay} · ${stage}` : stage;
  }
  return estimate ? `Day ${estimate.day} · ${estimate.stage} (estimated)` : undefined;
}

function DeviceOfflineBadge({ offline, styles, theme }) {
  return <View accessibilityLiveRegion="polite" aria-live="polite">
    {offline && <View style={styles.offlineBadge} testID="plant-device-offline">
      <CloudOff size={15} color={theme.warningDark} aria-hidden />
      <Text style={styles.offlineLabel}>Device offline</Text>
    </View>}
  </View>;
}

export function PlantLogsHeading({ title = 'Plant logs', description = 'Photos, notes, and sensor readings for each crop.', deviceOffline }) {
  const theme = useThemeColors();
  const { width } = useWindowDimensions();
  const styles = useMemo(() => createStyles(theme, width >= 990), [theme, width >= 990]);
  return <View style={styles.headingRow}>
    <View style={styles.heading}>
      <Text accessibilityRole="header" style={styles.title}>{title}</Text>
      <Text style={styles.secondary}>{description}</Text>
    </View>
    {deviceOffline !== undefined && <DeviceOfflineBadge offline={deviceOffline} styles={styles} theme={theme} />}
  </View>;
}

function TrendChart({ points, metric, selectedDate, onDate, target, cropTargets, window, live = false }) {
  const theme = useThemeColors();
  const { width: windowWidth } = useWindowDimensions();
  const [layoutWidth, setLayoutWidth] = useState(null);
  const [hoveredKey, setHoveredKey] = useState(null);
  const [inspectedKey, setInspectedKey] = useState(null);
  const [keyboardKey, setKeyboardKey] = useState(null);
  const instructionsId = useId();
  const desktop = windowWidth >= 990;
  const phone = windowWidth < 600;
  const web = Platform.OS === 'web';
  const width = layoutWidth || (desktop ? 780 : 330);
  const height = desktop ? 318 : 235;
  const measured = points.filter(point => Number.isFinite(point.value));
  const bands = useMemo(() => {
    if (!cropTargets || !measured.length || (!live && !measured.some(point => point.withinDay))) return [];
    const start = measured[0].time;
    const end = measured.at(-1).time;
    const step = 15 * 60 * 1000;
    const ranges = [];
    let cursor = start;
    do {
      const context = deviceCropTargetsAt(cropTargets, new Date(cursor));
      const next = Math.min(end, (Math.floor(cursor / step) + 1) * step);
      const last = ranges.at(-1);
      if (last?.period === context.period) last.end = next;
      else ranges.push({ start: cursor, end: next, period: context.period, range: context.thresholds[metric.key] });
      cursor = next;
    } while (cursor < end);
    return ranges;
  }, [points, cropTargets, live, metric.key]);
  if (!measured.length) return <View style={{ minHeight: 160, justifyContent: 'center' }}>
    <Text style={[typography.body, { color: theme.textSecondary }]}>No measured {metricLabel(metric)} readings in this period.</Text>
  </View>;

  const earliest = window?.start ?? measured[0].time;
  const latest = window?.end ?? measured.at(-1).time;
  const valueBounds = measured.map(point => point.value);
  const bottom = Math.min(...valueBounds);
  const top = Math.max(...valueBounds);
  const precision = 10 ** -metric.decimals;
  const padding = Math.max((top - bottom) * 0.25, precision * 2);
  const minimum = bottom - padding;
  const maximum = top + padding;
  const axisLabelWidth = Math.max(minimum.toFixed(metric.decimals).length, maximum.toFixed(metric.decimals).length) * 7;
  const xStart = phone ? axisLabelWidth + 8 : 46;
  const xEnd = Math.max(width - (phone ? spacing.sm : 28), xStart + 1);
  const yStart = phone ? 24 : 40;
  const yEnd = height - 36;
  const x = timestamp => earliest === latest
    ? (xStart + xEnd) / 2
    : xStart + (timestamp - earliest) / (latest - earliest) * (xEnd - xStart);
  const y = value => yEnd - (value - minimum) / (maximum - minimum) * (yEnd - yStart);
  const zones = bands.length ? bands : target ? [{ range: target }] : [];
  const colors = { normal: theme.successDark, warning: theme.warningDark, critical: theme.danger };
  const cropSchedule = cropTargets && deviceCropTargetsAt(cropTargets, new Date(measured[0].time));
  const pointTone = point => {
    if (live && cropTargets) {
      const range = bands.find(band => point.time >= band.start && point.time < band.end)?.range ??
        deviceCropTargetsAt(cropTargets, new Date(point.time)).thresholds[metric.key];
      return colors[targetStatus(point.value, range)] ?? theme.accent;
    }
    // A saved average can span both schedules. Color it only when they agree.
    const day = targetStatus(point.value, cropSchedule?.day[metric.key]);
    const night = targetStatus(point.value, cropSchedule?.night[metric.key]);
    return (day === night ? colors[day] : undefined) ?? theme.accent;
  };
  const segments = [];
  let segment;
  for (const point of points) {
    if (point.breakBefore) segment = undefined;
    if (!Number.isFinite(point.value)) { segment = undefined; continue; }
    if (!segment) { segment = []; segments.push(segment); }
    segment.push({ ...point, x: x(point.time), y: y(point.value) });
  }
  const trace = segments.map(smoothTrendPath).join(' ');
  const plotted = segments.flat();
  const selected = live ? undefined : plotted.filter(point => point.date === selectedDate).at(-1);
  const inspected = plotted.find(point => point.key === (hoveredKey ?? keyboardKey ?? inspectedKey));
  const marker = inspected ?? selected;
  const activeIndex = Math.max(0, plotted.indexOf(marker ?? plotted.at(-1)));
  const byDay = [...new Map(measured.map(point => [point.date, point])).values()];
  byDay[0] = measured[0];
  const dateAxis = window && window.from !== window.to;
  const labelPoints = dateAxis ? [
    { key: 'range-start', time: earliest, date: window.from },
    ...byDay.filter(point => point.date > window.from && point.date < window.to),
    { key: 'range-end', time: latest, date: window.to },
  ] : byDay.length > 1 && measured.some(point => point.withinDay) ? byDay : measured;
  const labels = labelPoints.slice(0, 1);
  if (labelPoints.length > 1) {
    const lastLabel = labelPoints.at(-1);
    const candidates = labelPoints.length <= (desktop ? 7 : 4)
      ? labelPoints.slice(1, -1) : [labelPoints[Math.floor(labelPoints.length / 2)]];
    for (const point of candidates) {
      const position = x(point.time);
      // Edge labels extend into the plot, so reserve room on both sides of an interior label.
      if (position - x(labels.at(-1).time) >= 60 && x(lastLabel.time) - position >= 60) labels.push(point);
    }
    labels.push(lastLabel);
  }
  const hasGaps = segments.length > 1;
  const plotLabel = metricLabel(metric) + ' readings';
  const detail = point => [readingDateLabel(point.date), (live || point.withinDay) && point.label].filter(Boolean).join(' · ');
  const readingType = point => live ? 'Device sample' : point.withinDay ? '4-hour average' : 'Daily average';
  const tooltipWidth = Math.min(190, width - 2 * spacing.xs);
  const tooltipX = inspected && Math.min(width - tooltipWidth - spacing.xs, Math.max(spacing.xs, inspected.x - tooltipWidth / 2));
  const tooltipY = inspected && (inspected.y >= 94 ? inspected.y - 82 : inspected.y + spacing.md);
  const valuePoint = plotted[activeIndex];
  const valueText = formatReading(valuePoint.value, metric) + ' · ' + detail(valuePoint) + ' · ' + readingType(valuePoint);

  const inspectPoint = point => {
    setKeyboardKey(null);
    setInspectedKey(point.key);
    onDate?.(point.date);
  };
  const moveInspection = index => setKeyboardKey(plotted[Math.min(plotted.length - 1, Math.max(0, index))].key);
  const pointAtLocation = (x, y, slop) => y >= yStart - slop && y <= yEnd + slop
    ? findTrendPointAtX(segments, x, slop) : undefined;
  const pointAtPointer = (event, slop) => {
    const { left, top, width: renderedWidth } = event.currentTarget.getBoundingClientRect();
    return renderedWidth ? pointAtLocation((event.clientX - left) * width / renderedWidth, event.clientY - top, slop) : undefined;
  };
  const webInteraction = web ? {
    tabIndex: 0,
    'aria-describedby': instructionsId,
    'aria-valuemin': 1,
    'aria-valuemax': plotted.length,
    'aria-valuenow': activeIndex + 1,
    'aria-valuetext': valueText,
    onPointerMove: event => {
      if (event.pointerType !== 'touch') setHoveredKey(pointAtPointer(event, 16)?.key ?? null);
    },
    onPointerLeave: () => setHoveredKey(null),
    onClick: event => {
      const point = event.detail === 0 ? valuePoint : pointAtPointer(event, 22);
      if (point) inspectPoint(point);
      else setInspectedKey(null);
    },
    onFocus: event => {
      if (event.currentTarget.matches(':focus-visible')) moveInspection(activeIndex);
    },
    onBlur: () => setKeyboardKey(null),
    onKeyDown: event => {
      setHoveredKey(null);
      switch (event.key) {
        case 'ArrowLeft': case 'ArrowDown': moveInspection(activeIndex - 1); break;
        case 'ArrowRight': case 'ArrowUp': moveInspection(activeIndex + 1); break;
        case 'Home': moveInspection(0); break;
        case 'End': moveInspection(plotted.length - 1); break;
        case 'Enter': case ' ': inspectPoint(valuePoint); break;
        case 'Escape': setKeyboardKey(null); setInspectedKey(null); break;
        default: return;
      }
      event.preventDefault();
    },
  } : {
    accessible: true,
    accessibilityHint: 'Swipe up or down to inspect readings. Activate to select the reading.',
    accessibilityValue: { min: 1, max: plotted.length, now: activeIndex + 1, text: valueText },
    accessibilityActions: [{ name: 'increment' }, { name: 'decrement' }, { name: 'activate', label: 'Show saved day' }],
    onAccessibilityAction: event => {
      const { actionName } = event.nativeEvent;
      if (actionName === 'activate') inspectPoint(valuePoint);
      else moveInspection(activeIndex + (actionName === 'increment' ? 1 : -1));
    },
  };

  return <View testID="plant-trend-plot">
    {web && <Text nativeID={instructionsId} style={{ display: 'none' }}>Use the arrow keys to inspect readings. Press Enter to select a reading or Escape to close the reading.</Text>}
    <View {...webInteraction} accessibilityRole="adjustable" accessibilityLabel={plotLabel}
      onLayout={event => {
        const next = Math.round(event.nativeEvent.layout.width);
        if (next > 0) setLayoutWidth(next);
      }} style={{ width: '100%', minHeight: height, borderRadius: borderRadius.sm }}>
      <Svg width="100%" height={height} viewBox={'0 0 ' + width + ' ' + height} pointerEvents="none"
        {...(web ? { 'aria-hidden': true } : { accessible: false })}>
        {zones.map(({ start, end, range }, index) => {
          if (!range) return null;
          const left = start == null || earliest === latest ? xStart : x(start);
          const right = end == null || earliest === latest ? xEnd : x(end);
          const { min, max, warningMin, warningMax } = range;
          const guides = new Map([[warningMin, theme.warningDark], [warningMax, theme.warningDark],
            [min, theme.successDark], [max, theme.successDark]]);
          return [...guides].filter(([value]) => value > minimum && value < maximum).map(([value, color]) =>
            <Line key={index + ':' + value} x1={left} x2={right} y1={y(value)} y2={y(value)}
              stroke={color} opacity={0.5} strokeDasharray="4 4" />);
        })}
        <Line x1={xStart} x2={xStart} y1={yStart} y2={yEnd} stroke={theme.textMuted} />
        <Line x1={xStart} x2={xEnd} y1={yEnd} y2={yEnd} stroke={theme.textMuted} />
        {[maximum, (maximum + minimum) / 2, minimum].map(value => <ReactAxis key={value}
          position={y(value)} value={value.toFixed(metric.decimals)} xStart={xStart} xEnd={xEnd} theme={theme} />)}
        {marker && <Line x1={marker.x} x2={marker.x} y1={yStart} y2={yEnd} stroke={theme.textMuted} strokeDasharray="3 4" />}
        {inspected && <Line x1={xStart} x2={xEnd} y1={inspected.y} y2={inspected.y} stroke={theme.textMuted} opacity={0.6} strokeDasharray="3 4" />}
        <G {...(web && { className: 'hg-trend-trace' })}>
          <Path d={trace} fill="none" stroke={theme.accent} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
          {plotted.map(point => <Circle key={point.key} cx={point.x} cy={point.y}
            r={measured.length < 14 ? 3 : 1.5} fill={theme.surface} stroke={pointTone(point)} strokeWidth={2} />)}
        </G>
        {marker && <Circle cx={marker.x} cy={marker.y} r={7} fill={pointTone(marker)} stroke={theme.surface} strokeWidth={2} />}
        {labels.map(point => <SvgText key={point.key} x={x(point.time)} y={height - 12} fill={theme.textSecondary} fontSize={11}
          textAnchor={point === labels[0] && labels.length > 1 ? 'start' : point === labels.at(-1) && labels.length > 1 ? 'end' : 'middle'}>{dateAxis || labelPoints === byDay ? dateLabel(point.date) : point.label}</SvgText>)}
      </Svg>
      {!web && <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={event => {
        const { locationX, locationY } = event.nativeEvent;
        const point = pointAtLocation(locationX, locationY, 22);
        if (point) inspectPoint(point);
        else setInspectedKey(null);
      }} />}
      {inspected && <View pointerEvents="none" accessible={false} testID="plant-trend-tooltip" style={{
        position: 'absolute', left: tooltipX, top: tooltipY, width: tooltipWidth, padding: spacing.sm,
        borderWidth: 1, borderColor: theme.borderStrong, borderRadius: borderRadius.sm, backgroundColor: theme.surface,
        ...shadows.card,
      }}>
        <Text style={[typography.body, { color: theme.text, fontWeight: '700' }]}>{metricLabel(metric)} · {formatReading(inspected.value, metric)}</Text>
        <Text style={[typography.bodySmall, { color: theme.textSecondary }]}>{detail(inspected)}</Text>
        <Text style={[typography.bodySmall, { color: theme.textSecondary }]}>{readingType(inspected)}</Text>
      </View>}
    </View>
    {(cropSchedule?.day[metric.key] || cropSchedule?.night[metric.key]) &&
      <View testID="plant-trend-legend" style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.md }}>
        <Text style={[typography.bodySmall, { color: colors.normal }]}>● Optimal</Text>
        <Text style={[typography.bodySmall, { color: colors.warning }]}>● Warning</Text>
        <Text style={[typography.bodySmall, { color: colors.critical }]}>● Critical</Text>
      </View>}
    {hasGaps && <Text style={[typography.bodySmall, { color: theme.textSecondary }]}>Gaps show when readings were unavailable.</Text>}
  </View>;
}

function ReactAxis({ position, value, xStart, xEnd, theme }) {
  return <>
    <Line x1={xStart} x2={xEnd} y1={position} y2={position} stroke={theme.border} strokeDasharray="3 4" />
    <SvgText x={xStart - 6} y={position + 4} fill={theme.textSecondary} textAnchor="end" fontSize={11}>{value}</SvgText>
  </>;
}

function TrendPie({ points, metric, rangeFor }) {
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
    No measured {metricLabel(metric)} readings in this period.
  </Text>;
  const edge = angle => [80 + 76 * Math.sin(angle), 80 - 76 * Math.cos(angle)].join(' ');
  let angle = 0;
  return <View style={pieStyles.layout} testID="plant-trend-pie">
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
    <View style={pieStyles.legend}>
      <Text style={[typography.body, { color: theme.text }]}>{total} plotted {total === 1 ? 'reading' : 'readings'}</Text>
      {segments.map(({ count, color, label }) => <View key={label} style={pieStyles.legendRow}>
        <View style={[pieStyles.swatch, { backgroundColor: color }]} />
        <Text style={[typography.bodySmall, { color: theme.textSecondary, flexShrink: 1 }]}>
          {label} · {count} ({(count / total * 100).toLocaleString(undefined, { maximumFractionDigits: 1 })}%)
        </Text>
      </View>)}
    </View>
  </View>;
}

const pieStyles = StyleSheet.create({
  layout: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: spacing.md, paddingVertical: spacing.md },
  legend: { gap: spacing.xs, maxWidth: '100%', minWidth: 0 },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  swatch: { width: 10, height: 10, borderRadius: 5 },
});

function RecentDeviceChart({ sensorSet, metric, date, onDate, timeZone, workspaceTelemetry, chartType }) {
  const theme = useThemeColors();
  const telemetry = useSensorData(workspaceTelemetry ? null : sensorSet.id);
  const { history, deviceId, loading } = workspaceTelemetry ?? telemetry;
  const points = useMemo(() => {
    const samples = history.filter(point => point.deviceId === deviceId).slice(-50);
    return samples.map((point, index) => ({
      key: point.bootId + '-' + point.sampleSequence + '-' + index,
      time: point.observedAt,
      date: getFarmDateString(new Date(point.observedAt), timeZone),
      label: new Date(point.observedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', hour12: true, timeZone }),
      value: alertEligible(point, metric.key, point.observedAt) ? getEffectiveSetTelemetry(point, sensorSet)?.[metric.key] : null,
      breakBefore: index > 0 && shouldBreakTelemetryTrend(samples[index - 1], point),
    }));
  }, [deviceId, history, metric.key, sensorSet, timeZone]);
  if (loading && !points.length) return <Text style={[typography.body, { color: theme.textSecondary }]}>Loading device readings…</Text>;
  if (chartType === 'pie') return <TrendPie points={points} metric={metric} rangeFor={point => sensorSet.cropTargets
    ? deviceCropTargetsAt(sensorSet.cropTargets, new Date(point.time)).thresholds[metric.key]
    : sensorSet.thresholds?.[metric.key]} />;
  return <TrendChart key={metric.key} points={points} metric={metric} selectedDate={date} onDate={onDate}
    cropTargets={sensorSet.cropTargets} live />;
}

export default function PlantEvidenceWorkspace({
  plant, sensorSet, logs, chartLogs, chartWindow, showingEarlierDates, onChartDay,
  metrics, period, onPeriod, trendsEnabled, logOptions = [],
  onAdd, onMarkHarvested, harvestDisabled, onExport, onInspectPhoto, onDownload, onBack,
  exporting, savedDate, controls, renderDayActions, workspaceTelemetry,
  canAdd = true, liveEnabled = true, emptyMessage, showPhotoEmpty = true, deviceOffline,
}) {
  const theme = useThemeColors();
  const { width } = useWindowDimensions();
  const desktop = width >= 990;
  const phone = width < 600;
  const styles = useMemo(() => createStyles(theme, desktop), [theme, desktop]);
  const [metricKey, setMetricKey] = useState(null);
  const [chartType, setChartType] = useState('line');
  const [selectedDate, setSelectedDate] = useState(null);
  const [picker, setPicker] = useState(null);
  const pickerTitleId = useId();
  const pickerClose = useRef(null);
  const sensorPicker = useRef(null);
  const [expandedDay, setExpandedDay] = useState(null);
  useEffect(() => {
    if (savedDate) { setSelectedDate(savedDate); setExpandedDay(savedDate); }
  }, [savedDate]);
  const selectedLog = logs.find(log => log.dateString === selectedDate) || logs[0];
  const featured = ['ph', 'temperature', 'tds'].flatMap(key => metrics.filter(metric => metric.key === key));
  const summaryMetrics = (featured.length ? featured : metrics).slice(0, 3);
  const orderedMetrics = [...featured, ...metrics.filter(metric => !featured.includes(metric))];
  const sourceLogs = useMemo(() => chartLogs.filter(log => log.sensorSetId === sensorSet?.id), [chartLogs, sensorSet?.id]);
  const logByDate = useMemo(() => new Map(sourceLogs.map(log => [log.dateString, log])), [sourceLogs]);
  const metric = orderedMetrics.find(item => item.key === metricKey)
    ?? orderedMetrics.find(({ key }) => period !== 'live' && sourceLogs.some(log => Number.isFinite(log.readings?.[key])
      || (period === '7d' && log.trend?.some(point => Number.isFinite(point.timestamp) && Number.isFinite(point.readings?.[key])))))
    ?? orderedMetrics[0];
  const photos = selectedLog?.photos?.filter(photo => photo.imageUrl) ?? [];
  const photo = photos[0];
  const cropImage = plant?.name ? getCropImage(plant.name) ?? (plant.imageUrl ? { uri: plant.imageUrl } : undefined) : undefined;
  const selectedPeriod = EVIDENCE_PERIODS.find(option => option.id === period);
  const showChart = trendsEnabled && metric;
  const timeZone = plant?.timeZone ?? sensorSet?.thresholdPolicy?.timeZone ?? 'Asia/Kolkata';
  const timeFormat = useMemo(() => new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', hour12: true, timeZone }), [timeZone]);
  const dayStart = useMemo(() => createFarmDayStart(timeZone), [timeZone]);
  const points = useMemo(() => {
    if (!metric || period === 'live') return [];
    return plantTrendPoints(sourceLogs, metric.key, period === '7d', dayStart)
      .map(point => ({ ...point, label: point.withinDay ? timeFormat.format(point.time) : dateLabel(point.date) }));
  }, [dayStart, metric, period, sourceLogs, timeFormat]);
  const domain = chartWindow && {
    ...chartWindow, start: dayStart(chartWindow.from), end: dayStart(nextCalendarDay(chartWindow.to)) - 1,
  };
  const hasWithinDay = points.some(point => point.withinDay);
  const chartDates = chartWindow && (chartWindow.from === chartWindow.to ? dateLabel(chartWindow.to)
    : dateLabel(chartWindow.from) + ' – ' + dateLabel(chartWindow.to));
  const chartSubtitle = period === 'live' ? 'Recent measured samples' : [
    !phone && sensorSet?.name, chartDates, points.length > 0 && (hasWithinDay ? '4-hour averages' : 'Daily averages'),
  ].filter(Boolean).join(' · ');
  const savedTarget = selectedLog?.sensorSetId === sensorSet?.id ? selectedLog?.thresholdContext?.thresholds?.[metric?.key] : null;
  const target = savedTarget ?? (sensorSet && metric ? getPlantTargets(sensorSet, new Date()).thresholds?.[metric.key] : null);
  const showTarget = period !== 'live' && (!sensorSet?.cropTargets || savedTarget) &&
    target && Number.isFinite(target.min) && Number.isFinite(target.max);
  const selectDate = date => {
    if (!logs.some(log => log.dateString === date)) return;
    setSelectedDate(date);
    setExpandedDay(date);
  };
  const stageLabel = plant && getStageLabel(plant, selectedLog?.dateString, timeZone, selectedLog);

  const deviceName = sensorSet?.name || 'Unassigned device';
  const logLabel = deviceName + ' · ' + (plant?.name || 'No crop');
  const logSelector = <PressableScale accessibilityRole="button" accessibilityLabel={'Choose crop log, ' + logLabel}
    accessibilityState={{ expanded: picker === 'log' }} onPress={() => setPicker('log')}
    disabled={!logOptions.length} style={phone && plant ? styles.heroControl : [styles.control, !desktop && styles.controlStretch]}>
    <MapPin size={17} color={theme.accent} />
    <Text style={styles.controlLabel} numberOfLines={1}>{phone && plant ? deviceName : logLabel}</Text>
    {!!logOptions.length && <ChevronDown size={16} color={theme.textSecondary} />}
  </PressableScale>;
  const periodSelector = <PressableScale accessibilityRole="button" accessibilityLabel={'Choose date range, ' + selectedPeriod?.label}
    accessibilityState={{ expanded: picker === 'period' }}
    onPress={() => setPicker('period')} style={phone ? styles.datePicker : [styles.control, !desktop && styles.controlStretch]}>
    <CalendarDays size={phone ? 14 : 17} color={theme.accent} /><Text style={styles.controlLabel} numberOfLines={1}>{phone ? selectedPeriod?.compactLabel : selectedPeriod?.label}</Text><ChevronDown size={15} color={theme.textSecondary} />
  </PressableScale>;
  let pickerTitle = 'Date range';
  let choices = [];
  if (picker === 'log') {
    pickerTitle = 'Choose crop log';
    choices = logOptions;
  } else if (picker === 'sensor') {
    pickerTitle = 'Choose sensor';
    choices = orderedMetrics.map(item => ({
      id: item.key, label: metricLabel(item), selected: item.key === metric.key, onPress: () => setMetricKey(item.key),
    }));
  } else if (picker === 'period') {
    choices = EVIDENCE_PERIODS.filter(option => option.id !== 'live' || (trendsEnabled && liveEnabled))
      .map(option => ({ ...option, selected: period === option.id, onPress: () => onPeriod(option.id) }));
  }
  const closePicker = () => {
    if (Platform.OS === 'web' && picker === 'sensor') requestAnimationFrame(() => sensorPicker.current?.focus?.());
    setPicker(null);
  };
  const choiceWindow = <Modal visible={picker !== null} transparent animationType="none" aria-labelledby={pickerTitleId}
    onShow={() => pickerClose.current?.focus?.()} onRequestClose={closePicker}>
    <View style={styles.pickerOverlay}>
      <Pressable style={StyleSheet.absoluteFill} accessible={false} tabIndex={-1}
        importantForAccessibility="no-hide-descendants" onPress={closePicker} />
      <View accessibilityViewIsModal style={styles.pickerPanel} testID="plant-log-picker">
        <View style={styles.pickerHeader}>
          <Text nativeID={pickerTitleId} accessibilityRole="header" style={styles.panelTitle}>{pickerTitle}</Text>
          <Pressable ref={pickerClose} accessibilityRole="button" accessibilityLabel="Close picker" onPress={closePicker} style={styles.pickerClose}>
            <X size={19} color={theme.textSecondary} />
          </Pressable>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" style={styles.pickerList}>
          {choices.map(choice => <PressableScale key={choice.id} accessibilityRole="button" accessibilityState={{ selected: !!choice.selected }}
            accessibilityLabel={[choice.label, choice.detail].filter(Boolean).join(', ')}
            style={[styles.pickerOption, choice.selected && styles.selected]} onPress={() => { closePicker(); if (!choice.selected) choice.onPress(); }}>
            <View style={styles.pickerCopy}>
              <Text style={styles.controlLabel}>{choice.label}</Text>
              {!!choice.detail && <Text style={styles.secondary}>{choice.detail}</Text>}
            </View>
            {!!choice.selected && <Check size={18} color={theme.accent} />}
          </PressableScale>)}
        </ScrollView>
      </View>
    </View>
  </Modal>;
  const phoneAction = phone && styles.phoneControl;
  const addLog = canAdd && <PressableScale accessibilityRole="button" onPress={onAdd}
    style={[styles.action, styles.primaryAction, phoneAction]}>
    <Plus size={phone ? 15 : 18} color={theme.adapt('#111914', '#FFFFFF')} /><Text style={styles.primaryLabel}>Add log</Text>
  </PressableScale>;
  const markHarvested = onMarkHarvested && <PressableScale accessibilityRole="button" onPress={onMarkHarvested}
    disabled={harvestDisabled} style={[styles.action, phoneAction, phone && styles.phoneHarvest, harvestDisabled && { opacity: 0.55 }]}>
    <Text style={[styles.linkLabel, styles.centerLabel, styles.actionLabel]}>Mark harvested</Text>
  </PressableScale>;
  const canExport = logs.length > 0 && !exporting;
  const exportRecords = <PressableScale accessibilityRole="button" accessibilityLabel="Export plant logs" aria-haspopup="dialog"
    accessibilityHint="Choose the saved dates and file format to export." disabled={!canExport}
    onPress={onExport} style={[styles.action, phoneAction, !canExport && { opacity: 0.55 }]}>
    <Download size={phone ? 14 : 17} color={theme.accent} /><Text style={[styles.controlLabel, styles.centerLabel]}>{exporting ? 'Preparing…' : 'Export'}</Text>
  </PressableScale>;

  const recordPanel = plant && <View style={[styles.panel, desktop && showChart && styles.recordWide]} testID="plant-evidence-selection" {...(Platform.OS === 'web' && { dataSet: { hygrowPanel: 'true' } })}>
    {!phone && <Text accessibilityRole="header" style={styles.panelTitle}>{selectedLog ? dateLabel(selectedLog.dateString) + ' log' : 'Selected log'}</Text>}
    {photo ? <PressableScale accessibilityRole="button" accessibilityLabel="Open saved photo" onPress={() => onInspectPhoto(photo, selectedLog)} style={styles.photo}>
      <SafeImage source={{ uri: photo.imageUrl }} useFallback={false} resizeMode="cover" style={styles.fillImage} />
    </PressableScale> : !phone && cropImage ? <View testID="plant-crop-reference" style={styles.cropReference}>
      <View style={styles.photo}>
        <SafeImage accessibilityLabel={plant.name + ' crop reference'} source={cropImage} useFallback={false}
          resizeMode="cover" style={styles.fillImage} />
      </View>
      <Text style={styles.secondary}>Crop reference</Text>
    </View> : selectedLog && showPhotoEmpty && <View style={styles.photoEmpty}><ImageOff size={20} color={theme.textMuted} />
      <Text style={styles.secondary}>No photo attached</Text>
    </View>}
    {photos.length > 1 && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.metrics}>
      {photos.slice(1).map((item, index) => <PressableScale key={item.id} accessibilityRole="button" accessibilityLabel={'Open saved photo ' + (index + 2)}
        onPress={() => onInspectPhoto(item, selectedLog)} style={styles.thumbnail}>
        <SafeImage source={{ uri: item.imageUrl }} useFallback={false} resizeMode="cover" style={styles.fillImage} />
      </PressableScale>)}
    </ScrollView>}
    {selectedLog?.notes ? <View style={styles.recordLabel}><StickyNote size={17} color={theme.accent} />
      <Text style={[styles.note, styles.noteColumn]}>{selectedLog.notes}</Text>
    </View> : null}
    {(selectedLog || stageLabel) && <View style={styles.recordLine}><View style={styles.recordLabel}><Sprout size={17} color={theme.accent} />
      <Text style={styles.secondary}>Stage</Text></View><Text style={[styles.reading, styles.recordStage]}>{stageLabel || 'Unrecorded'}</Text>
    </View>}
    {selectedLog ? <>
      {(phone ? orderedMetrics.filter(item => Number.isFinite(selectedLog.readings?.[item.key])) : summaryMetrics).map(item => {
        const MetricIcon = metricIcons[item.key];
        return <View key={item.key} style={styles.recordLine}><View style={styles.recordLabel}>
          {MetricIcon && <MetricIcon size={17} color={theme.accent} />}<Text style={styles.secondary}>{item.short}</Text></View>
          <Text style={styles.reading}>{formatReading(selectedLog.readings?.[item.key], item)}</Text></View>;
      })}
      <PressableScale accessibilityRole="button" onPress={() => onDownload(selectedLog)} style={styles.textAction}>
        <Download size={16} color={theme.accent} /><Text style={styles.linkLabel}>Download day</Text>
      </PressableScale>
    </> : <Text style={styles.secondary}>{emptyMessage || (canAdd ? 'Add a log to save an observation or photo.' : 'No log selected.')}</Text>}
  </View>;

  function renderDayDetail(log) {
    const readings = orderedMetrics.filter(item => Number.isFinite(log.readings?.[item.key]));
    const dayPhotos = (log.photos ?? []).filter(item => item.imageUrl);
    const stage = getStageLabel(plant, log.dateString, timeZone, log);
    const downloadDay = <PressableScale accessibilityRole="button" onPress={() => onDownload(log)} style={styles.textAction}>
      <Download size={16} color={theme.accent} /><Text style={styles.linkLabel}>Download day</Text>
    </PressableScale>;
    return <View style={styles.dayDetail} testID="plant-day-detail">
      <View style={styles.entriesHeader}>
        <View style={styles.dayHeading}>
          <Text accessibilityRole="header" style={styles.reading}>{readingDateLabel(log.dateString)}</Text>
          {!!stage && <Text style={styles.secondary}>{stage}</Text>}
        </View>
        {!phone && downloadDay}
      </View>
      {readings.length > 0 ? <View style={[styles.dayReadings, phone && styles.phoneReadings]}>
        <Text style={styles.dayReadingsTitle}>{log.sampleCount > 0
          ? `Daily average · ${log.sampleCount} ${log.sampleCount === 1 ? 'sample' : 'samples'}` : 'Recorded readings'}</Text>
        <DayReadingGrid readings={readings} values={log.readings} styles={styles} theme={theme} />
      </View> : <Text style={styles.secondary}>No sensor readings recorded.</Text>}
      {!!log.notes && <Text style={styles.note}>{log.notes}</Text>}
      {dayPhotos.length ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.metrics}>
        {dayPhotos.map((item, index) => <PressableScale key={item.id || index} accessibilityRole="button"
          accessibilityLabel={'Open photo ' + (index + 1)} onPress={() => onInspectPhoto(item, log)} style={styles.dayPhoto}>
          <SafeImage source={{ uri: item.imageUrl }} useFallback={false} style={StyleSheet.absoluteFill} resizeMode="cover" />
        </PressableScale>)}
      </ScrollView> : showPhotoEmpty && <Text style={styles.secondary}>No photos attached.</Text>}
      {renderDayActions?.(log)}
      {phone && <View style={styles.dayFooter}>{downloadDay}</View>}
    </View>;
  }

  const allPlants = onBack && <PressableScale accessibilityRole="button" onPress={onBack} style={styles.catalogLink}>
    <ArrowLeft size={19} color={theme.accent} /><Text style={[styles.linkLabel, styles.catalogLabel]}>All plants</Text>
  </PressableScale>;

  if (!plant) return <View style={styles.workspace} testID="plant-evidence">
    {allPlants}
    <PlantLogsHeading deviceOffline={deviceOffline} />
    {!!logOptions.length && <View style={styles.selectors}>{logSelector}</View>}
    <View style={styles.panel} testID="plant-evidence-empty" {...(Platform.OS === 'web' && { dataSet: { hygrowPanel: 'true' } })}>
      <Text accessibilityRole="header" style={styles.panelTitle}>No crop growing</Text>
      <Text style={styles.secondary}>{emptyMessage || 'Start a crop to begin saving daily readings and photos.'}</Text>
      {controls}
    </View>
    {choiceWindow}
  </View>;

  const header = <>
    {allPlants}
    <PlantLogsHeading title={plant.name} deviceOffline={phone ? undefined : deviceOffline} />

    {phone ? <>
      <View style={styles.hero} testID="plant-mobile-crop">
        {cropImage && <View style={styles.heroImage}>
          <SafeImage accessibilityLabel={plant.name + ' crop reference'} source={cropImage} useFallback={false}
            resizeMode="cover" style={styles.fillImage} />
        </View>}
        <View style={styles.heroSelectors}>
          {logSelector}
          <DeviceOfflineBadge offline={deviceOffline} styles={styles} theme={theme} />
        </View>
        {!logs.length && stageLabel && <Text style={styles.heroStage}>{stageLabel}</Text>}
      </View>
      <View style={styles.actions} testID="plant-mobile-actions">
        {addLog}{markHarvested}{exportRecords}
      </View>
    </> : <View style={styles.toolbar}>
      <View style={styles.selectors}>
        {logSelector}{periodSelector}
      </View>
      <View style={[styles.actions, !desktop && styles.tabletActions]}>
        {addLog}{markHarvested}{exportRecords}
      </View>
    </View>}
    {choiceWindow}
  </>;
  return <View style={styles.workspace} testID="plant-evidence">
    {header}
    {controls}

    <View style={[styles.evidence, desktop && styles.evidenceWide]}>
      {showChart && <View style={[styles.panel, desktop && styles.chartWide, phone && styles.chartPhone]} testID="plant-evidence-chart" {...(Platform.OS === 'web' && { dataSet: { hygrowPanel: 'true' } })}>
        <View style={styles.chartHeader}>
          <View style={styles.chartHeading}>
            <Text accessibilityRole="header" style={styles.panelTitle}>Sensor trends</Text>
            {chartSubtitle && <Text style={styles.secondary} testID="plant-trend-range">{chartSubtitle}</Text>}
            {showingEarlierDates && <PressableScale accessibilityRole="button" onPress={() => {
              setSelectedDate(null);
              setExpandedDay(null);
              onChartDay(null);
            }} style={styles.textAction}><Text style={styles.linkLabel}>Back to latest</Text></PressableScale>}
          </View>
          <View style={styles.chartFilters}>
            <PressableScale ref={sensorPicker} accessibilityRole="button" accessibilityLabel={'Choose sensor, ' + metricLabel(metric)}
              accessibilityState={{ expanded: picker === 'sensor' }} onPress={() => setPicker('sensor')}
              style={[styles.sensorPicker, phone && styles.sensorPickerPhone]}>
              <Text style={styles.controlLabel} numberOfLines={1}>{metricLabel(metric)}</Text><ChevronDown size={16} color={theme.textSecondary} />
            </PressableScale>
            {phone && periodSelector}
          </View>
        </View>
        <View style={styles.chartTypeRow} accessibilityLabel="Chart type">
          {['line', 'pie'].map(type => <PressableScale key={type} accessibilityRole="button"
            accessibilityState={{ selected: chartType === type }}
            {...(Platform.OS === 'web' && { 'aria-pressed': chartType === type })}
            onPress={() => setChartType(type)}
            style={[styles.chartTypeButton, chartType === type && { borderColor: theme.accent }]}>
            <Text style={[styles.controlLabel, chartType === type && { color: theme.accent }]}>
              {type === 'line' ? 'Line chart' : 'Pie chart'}
            </Text>
          </PressableScale>)}
        </View>
        {period === 'live' && sensorSet ? <RecentDeviceChart sensorSet={sensorSet} metric={metric} date={selectedLog?.dateString} onDate={selectDate} timeZone={timeZone} workspaceTelemetry={workspaceTelemetry} chartType={chartType} />
          : chartType === 'pie' ? <TrendPie points={points} metric={metric}
            rangeFor={point => logByDate.get(point.date)?.thresholdContext?.thresholds?.[metric.key]} />
            : <TrendChart key={metric.key + period + chartWindow?.to} points={points} metric={metric} selectedDate={selectedLog?.dateString} onDate={selectDate}
                target={showTarget ? target : null} cropTargets={sensorSet?.cropTargets} window={domain} />}
        {chartType === 'line' && showTarget && points.some(point => Number.isFinite(point.value)) && <Text style={styles.secondary}>
          {savedTarget ? 'Target on ' + dateLabel(selectedLog.dateString) : 'Current target'} · {formatReading(target.min, metric)}–{formatReading(target.max, metric)}
        </Text>}
      </View>}

      {!phone && recordPanel}
    </View>

    <View style={styles.panel} testID="plant-evidence-entries" {...(Platform.OS === 'web' && { dataSet: { hygrowPanel: 'true' } })}>
      <View style={styles.entriesHeader}><Text accessibilityRole="header" style={styles.panelTitle}>Crop history</Text></View>
      {!logs.length && <Text style={styles.secondary}>No saved entries for this crop yet.</Text>}
      {desktop && logs.length > 0 && <View style={styles.entryRow}>
        <Text style={[styles.secondary, styles.dateColumn]}>Date</Text><Text style={[styles.secondary, styles.noteColumn]}>Note</Text>
        <Text style={[styles.secondary, styles.stageColumn]}>Stage</Text>
        {summaryMetrics.map(item => <Text key={item.key} style={[styles.secondary, styles.metricColumn]}>{item.short}</Text>)}
        <View style={{ width: 16 }} />
      </View>}
      {logs.map(log => {
        const selected = log.id === selectedLog?.id;
        const expanded = expandedDay === log.dateString;
        const EntryChevron = expanded ? ChevronDown : ChevronRight;
        const estimate = !log.stage && estimateCropStage({ crop: plant?.name, plantingDate: plant?.plantingDate?.slice(0, 10),
          date: log.dateString, expectedDays: plant?.expectedDays ?? plant?.harvestCycleDays });
        const entryStage = log.stage || estimate?.stage;
        const estimated = log.stageSource === 'estimated' || !!estimate;
        return <View key={log.id}>
          <PressableScale accessibilityRole="button" accessibilityLabel={'View log for ' + dateLabel(log.dateString)}
            accessibilityState={{ expanded, selected }} onPress={() => {
              setSelectedDate(log.dateString);
              setExpandedDay(expanded ? null : log.dateString);
              onChartDay(log.dateString);
            }} style={[styles.entryRow, selected && styles.selectedEntry]}>
            <Text style={[styles.reading, styles.dateColumn]}>{dateLabel(log.dateString)}</Text>
            <Text numberOfLines={1} style={[styles.note, styles.noteColumn]}>{log.notes || (log.photos?.length ? 'Photo log' : 'Sensor record')}</Text>
            {desktop && <><View style={styles.stageColumn}><Text numberOfLines={1} style={[styles.secondary, !!entryStage && styles.stageChip]}>{entryStage ? entryStage + (estimated ? ' (est.)' : '') : '—'}</Text></View>
              {summaryMetrics.map(item => <Text key={item.key} style={[styles.reading, styles.metricColumn]}>{formatReading(log.readings?.[item.key], item)}</Text>)}</>}
            <EntryChevron size={16} color={theme.accent} />
          </PressableScale>
          {expanded && renderDayDetail(log)}
        </View>;
      })}
    </View>
  </View>;
}

function createStyles(theme, desktop) {
  const edge = { borderWidth: 1, borderColor: theme.borderStrong, backgroundColor: theme.surface };
  const button = { ...edge, minHeight: 44, flexDirection: 'row', gap: spacing.sm, alignItems: 'center', borderRadius: borderRadius.md, paddingHorizontal: spacing.sm };
  const serif = Platform.select({ web: 'Fraunces, Georgia, serif', ios: 'Georgia', android: 'serif' });
  return StyleSheet.create({
    workspace: { gap: spacing.md },
    catalogLink: { minHeight: 44, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    catalogLabel: { ...typography.body, fontWeight: '700' },
    headingRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    heading: { flexShrink: 1, minWidth: 0, gap: spacing.xs },
    offlineBadge: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs, borderRadius: borderRadius.full, backgroundColor: theme.surfaceMuted,
      borderWidth: 1, borderColor: theme.border },
    offlineLabel: { ...typography.caption, fontWeight: '700', color: theme.warningDark },
    title: { fontFamily: serif, fontSize: desktop ? 42 : 32, lineHeight: desktop ? 50 : 39, color: theme.text, fontWeight: '700' },
    secondary: { ...typography.bodySmall, color: theme.textSecondary },
    toolbar: { flexDirection: desktop ? 'row' : 'column', justifyContent: 'space-between', gap: spacing.sm },
    selectors: { flexDirection: 'row', gap: spacing.sm, flexShrink: 1 },
    control: { ...button, flex: 1, minWidth: 0, maxWidth: 270, paddingHorizontal: spacing.md },
    controlStretch: { maxWidth: '100%' },
    controlLabel: { ...typography.bodySmall, color: theme.text, flexShrink: 1, fontWeight: '600' },
    actions: { flexDirection: 'row', gap: spacing.sm },
    tabletActions: { justifyContent: 'flex-end' },
    action: { ...button, paddingHorizontal: spacing.md },
    phoneControl: { flex: 1, minWidth: 0, justifyContent: 'center', paddingHorizontal: spacing.xs, gap: spacing.xs },
    phoneHarvest: { flex: 1.45 },
    actionLabel: { flexShrink: 1 },
    centerLabel: buttonLabelAlignment,
    hero: { ...edge, borderRadius: borderRadius.xl, overflow: 'hidden' },
    heroImage: { aspectRatio: 1.8, overflow: 'hidden', backgroundColor: theme.surfaceLight },
    fillImage: { ...StyleSheet.absoluteFillObject, width: '100%', height: '100%' },
    heroSelectors: { flexDirection: 'row', alignItems: 'center', paddingRight: spacing.sm, backgroundColor: theme.surface },
    heroControl: { flex: 1, minWidth: 0, minHeight: 44, flexDirection: 'row', gap: spacing.xs, alignItems: 'center', paddingHorizontal: spacing.sm },
    pickerOverlay: { flex: 1, backgroundColor: theme.overlay, alignItems: 'center', justifyContent: 'center', padding: spacing.md },
    pickerPanel: { ...edge, width: '100%', maxWidth: 440, maxHeight: '78%', borderRadius: borderRadius.xl, padding: spacing.md, gap: spacing.sm },
    pickerHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    pickerClose: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    pickerList: { flexGrow: 0, flexShrink: 1 },
    pickerOption: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: borderRadius.sm, gap: spacing.sm },
    pickerCopy: { flex: 1, minWidth: 0 },
    heroStage: { ...typography.bodySmall, color: theme.textSecondary, paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
    primaryAction: { backgroundColor: theme.primary, borderColor: theme.primary },
    primaryLabel: { ...typography.bodySmall, ...buttonLabelAlignment, flexShrink: 1, fontWeight: '700', color: theme.adapt('#111914', '#FFFFFF') },
    selected: { backgroundColor: theme.activeTint },
    evidence: { gap: spacing.md },
    evidenceWide: { flexDirection: 'row', alignItems: 'stretch' },
    panel: { ...edge, padding: desktop ? spacing.lg : spacing.md, borderRadius: borderRadius.xl, gap: spacing.sm, minWidth: 0 },
    chartWide: { flex: 2 },
    chartPhone: { paddingHorizontal: 10 },
    recordWide: { flex: 1 },
    panelTitle: { ...typography.h3, fontSize: desktop ? 24 : 20, fontWeight: '700', color: theme.text },
    chartHeader: { flexDirection: desktop ? 'row' : 'column', alignItems: desktop ? 'center' : 'stretch', gap: spacing.sm },
    chartHeading: { gap: spacing.xs, flex: desktop ? 1 : undefined, minWidth: 0 },
    chartFilters: { flexDirection: 'row', gap: spacing.sm },
    chartTypeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
    chartTypeButton: { minHeight: 44, minWidth: 96, maxWidth: '100%', paddingHorizontal: spacing.sm,
      justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: theme.border,
      backgroundColor: theme.surfaceLight, borderRadius: borderRadius.sm },
    metrics: { flexDirection: 'row', gap: spacing.xs },
    datePicker: { ...button, flex: 1, minWidth: 0, justifyContent: 'space-between', gap: spacing.xs },
    sensorPicker: { ...button, justifyContent: 'space-between', flex: desktop ? undefined : 1, minWidth: desktop ? 168 : 0,
      paddingHorizontal: spacing.md },
    sensorPickerPhone: { flex: 1.45, paddingHorizontal: spacing.sm },
    photo: { height: desktop ? 211 : 178, overflow: 'hidden', borderRadius: borderRadius.md, backgroundColor: theme.surfaceLight },
    cropReference: { gap: spacing.xs },
    thumbnail: { width: 64, height: 48, overflow: 'hidden', borderRadius: borderRadius.sm, backgroundColor: theme.surfaceLight },
    photoEmpty: { minHeight: 70, flexDirection: 'row', gap: spacing.sm, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.surfaceLight, borderRadius: borderRadius.md },
    note: { ...typography.bodySmall, color: theme.text },
    recordLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: spacing.sm },
    recordLabel: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    recordStage: { flexShrink: 1, textAlign: 'right' },
    dayDetail: { padding: spacing.sm, paddingBottom: spacing.md, gap: spacing.sm },
    dayHeading: { flex: 1, gap: spacing.xs },
    dayReadings: { backgroundColor: theme.surfaceLight, borderRadius: borderRadius.md, padding: spacing.sm, gap: spacing.sm },
    dayReadingsTitle: { ...typography.bodySmall, color: theme.text, fontWeight: '700' },
    phoneReadings: { backgroundColor: 'transparent', padding: 0 },
    dayMetrics: { gap: dayMetricGap },
    dayMetricRow: { flexDirection: 'row', gap: dayMetricGap },
    dayMetric: { ...edge, flex: 1, minWidth: 0, minHeight: 108, borderColor: theme.border, padding: spacing.md,
      borderRadius: borderRadius.md, gap: spacing.sm, justifyContent: 'space-between' },
    dayMetricPhone: { minHeight: 94, padding: spacing.sm },
    dayMetricHeading: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    dayMetricIcon: { width: 29, height: 29, borderRadius: borderRadius.sm,
      backgroundColor: theme.surfaceLight, alignItems: 'center', justifyContent: 'center' },
    dayMetricLabel: { ...typography.bodySmall, flex: 1, minWidth: 0, color: theme.textSecondary, fontWeight: '600' },
    dayMetricValue: { fontSize: 25, fontWeight: '800', color: theme.text, fontVariant: ['tabular-nums'] },
    dayMetricValuePhone: { fontSize: 22 },
    dayMetricUnit: { ...typography.bodySmall, fontWeight: '600', color: theme.textSecondary },
    dayFooter: { alignItems: 'flex-end' },
    dayPhoto: { width: 100, height: 70, overflow: 'hidden', borderRadius: borderRadius.md },
    stageChip: { alignSelf: 'flex-start', backgroundColor: theme.activeTint, borderRadius: borderRadius.full, overflow: 'hidden', paddingHorizontal: spacing.sm, paddingVertical: spacing.xs },
    reading: { ...typography.bodySmall, color: theme.text, fontWeight: '700' },
    textAction: { minHeight: 44, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    linkLabel: { ...typography.bodySmall, fontWeight: '700', color: theme.accent },
    entriesHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    entryRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.sm, borderTopWidth: 1, borderTopColor: theme.border,
      borderLeftWidth: 3, borderLeftColor: 'transparent' },
    selectedEntry: { backgroundColor: theme.activeTint, borderLeftColor: theme.accent, borderRadius: borderRadius.sm },
    dateColumn: { width: desktop ? 88 : 65 },
    noteColumn: { flex: 2, minWidth: 0 },
    stageColumn: { flex: 1, minWidth: 0 },
    metricColumn: { flex: 0.9, minWidth: 0 },
  });
}
