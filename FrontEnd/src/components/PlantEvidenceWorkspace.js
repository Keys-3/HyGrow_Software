import { useEffect, useMemo, useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { CalendarDays, ChevronDown, ChevronRight, Download, ImageOff, MapPin, Plus, Sprout } from 'lucide-react-native';
import Svg, { Circle, Line, Path, Rect, Text as SvgText } from 'react-native-svg';

import { PressableScale } from './PressableScale';
import SafeImage from './SafeImage';
import useSensorData from '../hooks/useSensorData';
import { borderRadius, spacing, typography, useThemeColors } from '../theme/theme';
import { getFarmDateString, getPlantTargets } from '../utils/plantThresholds';
import { getEffectiveSetTelemetry } from '../utils/sensorSets';
import { alertEligible } from '../utils/telemetry';

export const EVIDENCE_PERIODS = [
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
  { id: '90d', label: 'Last 90 days' },
  { id: '180d', label: 'Last 6 months' },
  { id: '365d', label: 'All records' },
  { id: 'live', label: 'Recent device readings' },
];

const dateLabel = date => new Date(date + 'T12:00:00Z').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const formatReading = (value, metric) => Number.isFinite(value)
  ? value.toFixed(metric.decimals) + (metric.unit ? ' ' + metric.unit : '')
  : '—';

function TrendChart({ points, metric, selectedDate, onDate, target }) {
  const theme = useThemeColors();
  const [width, setWidth] = useState(0);
  const height = 218;
  const measured = points.filter(point => Number.isFinite(point.value));
  if (!measured.length) return <View style={{ minHeight: 160, justifyContent: 'center' }}>
    <Text style={[typography.body, { color: theme.textSecondary }]}>No measured {metric.short} readings in this period.</Text>
  </View>;

  const earliest = Math.min(...points.map(point => point.time));
  const latest = Math.max(...points.map(point => point.time));
  const valueBounds = measured.map(point => point.value);
  if (target) valueBounds.push(target.min, target.max);
  const bottom = Math.min(...valueBounds);
  const top = Math.max(...valueBounds);
  const padding = Math.max((top - bottom) * 0.15, 10 ** -metric.decimals);
  const minimum = bottom - padding;
  const maximum = top + padding;
  const xStart = 46;
  const xEnd = Math.max(width - 28, xStart + 1);
  const yStart = 20;
  const yEnd = height - 36;
  const x = timestamp => earliest === latest
    ? (xStart + xEnd) / 2
    : xStart + (timestamp - earliest) / (latest - earliest) * (xEnd - xStart);
  const y = value => yEnd - (value - minimum) / (maximum - minimum) * (yEnd - yStart);
  let newSegment = true;
  const trace = points.map(point => {
    if (!Number.isFinite(point.value)) { newSegment = true; return ''; }
    const command = newSegment ? 'M' : 'L';
    newSegment = false;
    return command + x(point.time) + ' ' + y(point.value);
  }).join(' ');
  const selected = measured.find(point => point.date === selectedDate);
  const labels = measured.length <= 4 ? measured : [measured[0], measured[Math.floor(measured.length / 2)], measured.at(-1)];

  return <View onLayout={event => setWidth(event.nativeEvent.layout.width)} style={{ minHeight: height }}>
    {width > 110 && <Svg width={width} height={height} accessibilityLabel={metric.short + ' measured trend'}>
      {target && <Rect x={xStart} y={y(target.max)} width={xEnd - xStart} height={Math.max(1, y(target.min) - y(target.max))} fill={theme.successLight} />}
      {[maximum, (maximum + minimum) / 2, minimum].map(value => <ReactAxis key={value}
        position={y(value)} value={value.toFixed(metric.decimals)} xStart={xStart} xEnd={xEnd} theme={theme} />)}
      {selected && <Line x1={x(selected.time)} x2={x(selected.time)} y1={yStart} y2={yEnd} stroke={theme.textMuted} strokeDasharray="3 4" />}
      <Path d={trace} fill="none" stroke={theme.primary} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
      {measured.map(point => <Circle key={point.key} cx={x(point.time)} cy={y(point.value)}
        r={selected === point ? 6 : measured.length < 14 ? 3 : 1.5}
        fill={selected === point ? theme.primary : theme.surface} stroke={theme.primary} strokeWidth={2} />)}
      {labels.map(point => <SvgText key={point.key} x={x(point.time)} y={height - 12} fill={theme.textSecondary} fontSize={11}
        textAnchor={point === labels[0] && labels.length > 1 ? 'start' : point === labels.at(-1) && labels.length > 1 ? 'end' : 'middle'}>{point.label}</SvgText>)}
      {onDate && measured.map(point => <Circle key={'select-' + point.key} cx={x(point.time)} cy={y(point.value)}
        r={13} fill="transparent" onPress={() => onDate(point.date)} />)}
    </Svg>}
  </View>;
}

function ReactAxis({ position, value, xStart, xEnd, theme }) {
  return <>
    <Line x1={xStart} x2={xEnd} y1={position} y2={position} stroke={theme.border} strokeDasharray="3 4" />
    <SvgText x={xStart - 6} y={position + 4} fill={theme.textSecondary} textAnchor="end" fontSize={11}>{value}</SvgText>
  </>;
}

function RecentDeviceChart({ sensorSet, metric, date, onDate }) {
  const theme = useThemeColors();
  const { history, deviceId, loading } = useSensorData(sensorSet.id);
  const points = useMemo(() => history.filter(point => point.deviceId === deviceId).slice(-50).map((point, index) => ({
    key: point.bootId + '-' + point.sampleSequence + '-' + index,
    time: point.observedAt,
    date: getFarmDateString(new Date(point.observedAt), sensorSet.thresholdPolicy?.timeZone),
    label: new Date(point.observedAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }),
    value: alertEligible(point, metric.key, point.observedAt) ? getEffectiveSetTelemetry(point, sensorSet)?.[metric.key] : null,
  })), [deviceId, history, metric.key, sensorSet]);
  if (loading && !points.length) return <Text style={[typography.body, { color: theme.textSecondary }]}>Loading device readings…</Text>;
  return <TrendChart points={points} metric={metric} selectedDate={date} onDate={onDate} />;
}

export default function PlantEvidenceWorkspace({
  plant, sensorSet, logs, allLogs, metrics, period, onPeriod, trendsEnabled, onCrops, onZone,
  onAdd, onExport, onDetails, onInspectPhoto, onDownload, exporting, savedDate, canAdd = true, showAllEntries = false, liveEnabled = true,
}) {
  const theme = useThemeColors();
  const { width } = useWindowDimensions();
  const desktop = width >= 990;
  const styles = useMemo(() => createStyles(theme, desktop), [theme, desktop]);
  const [metricKey, setMetricKey] = useState('ph');
  const [selectedDate, setSelectedDate] = useState(null);
  const [periodOpen, setPeriodOpen] = useState(false);
  useEffect(() => { if (savedDate) setSelectedDate(savedDate); }, [savedDate]);
  const selectedLog = logs.find(log => log.dateString === selectedDate) || logs[0];
  const featured = ['ph', 'temperature', 'tds'].flatMap(key => metrics.filter(metric => metric.key === key));
  const summaryMetrics = (featured.length ? featured : metrics).slice(0, 3);
  const orderedMetrics = [...featured, ...metrics.filter(metric => !featured.includes(metric))];
  const metric = orderedMetrics.find(metric => metric.key === metricKey) || orderedMetrics[0];
  const photos = selectedLog?.photos?.filter(photo => photo.imageUrl) ?? [];
  const photo = photos[0];
  const selectedPeriod = EVIDENCE_PERIODS.find(option => option.id === period);
  const showChart = trendsEnabled && metric;
  const sourceLogs = logs.filter(log => !!sensorSet && log.sensorSetId === sensorSet.id);
  const points = !metric || period === 'live' ? [] : [...sourceLogs].reverse().map(log => ({
    key: log.id, time: Date.parse(log.dateString), date: log.dateString, label: dateLabel(log.dateString),
    value: log.readings?.[metric.key],
  }));
  const savedTarget = selectedLog?.sensorSetId === sensorSet?.id ? selectedLog?.thresholdContext?.thresholds?.[metric?.key] : null;
  const target = savedTarget ?? (sensorSet && metric ? getPlantTargets(sensorSet, new Date()).thresholds?.[metric.key] : null);
  const showTarget = period !== 'live' && target && Number.isFinite(target.min) && Number.isFinite(target.max);
  const selectDate = date => { if (logs.some(log => log.dateString === date)) setSelectedDate(date); };

  return <View style={styles.workspace} testID="plant-evidence">
    <View style={styles.heading}>
      <Text accessibilityRole="header" style={styles.title}>Plant logs</Text>
      {desktop && <Text style={styles.secondary}>Photos, notes, and sensor readings for each crop.</Text>}
    </View>

    <View style={styles.toolbar}>
      <View style={styles.selectors}>
        <PressableScale accessibilityRole="button" accessibilityLabel={'Choose crop, ' + plant.name} onPress={onCrops} style={styles.control}>
          <Sprout size={17} color={theme.primary} /><Text style={styles.controlLabel} numberOfLines={1}>{plant.name}</Text><ChevronDown size={16} color={theme.textSecondary} />
        </PressableScale>
        <PressableScale accessibilityRole="button" accessibilityLabel={'Change sensor set, ' + (sensorSet?.name || 'Unassigned')} onPress={onZone} style={styles.control}>
          <MapPin size={17} color={theme.primary} /><Text style={styles.controlLabel} numberOfLines={1}>{sensorSet?.name || 'Choose sensor set'}</Text><ChevronDown size={16} color={theme.textSecondary} />
        </PressableScale>
        <PressableScale accessibilityRole="button" accessibilityLabel="Choose period" accessibilityState={{ expanded: periodOpen }} onPress={() => setPeriodOpen(open => !open)} style={styles.control}>
          <CalendarDays size={17} color={theme.primary} /><Text style={styles.controlLabel} numberOfLines={1}>{selectedPeriod?.label}</Text><ChevronDown size={16} color={theme.textSecondary} />
        </PressableScale>
      </View>
      <View style={styles.actions}>
        {canAdd && <PressableScale accessibilityRole="button" onPress={onAdd} style={[styles.action, styles.primaryAction]}>
          <Plus size={18} color={theme.adapt('#111914', '#FFFFFF')} /><Text style={styles.primaryLabel}>Add log</Text>
        </PressableScale>}
        <PressableScale accessibilityRole="button" accessibilityLabel="Export all plant records" disabled={!allLogs.length || exporting} onPress={onExport} style={[styles.action, (!allLogs.length || exporting) && { opacity: 0.55 }]}>
          <Download size={17} color={theme.primary} /><Text style={styles.controlLabel}>{exporting ? 'Preparing…' : 'Export'}</Text>
        </PressableScale>
      </View>
    </View>
    {periodOpen && <View style={styles.periodOptions}>
      {EVIDENCE_PERIODS.filter(option => option.id !== 'live' || (trendsEnabled && liveEnabled)).map(option =>
        <PressableScale key={option.id} accessibilityRole="button" accessibilityState={{ selected: period === option.id }}
          style={[styles.option, period === option.id && styles.selected]} onPress={() => { setPeriodOpen(false); onPeriod(option.id); }}>
          <Text style={styles.controlLabel}>{option.label}</Text>
        </PressableScale>)}
    </View>}

    <View style={[styles.evidence, desktop && styles.evidenceWide]}>
      {showChart && <View style={[styles.panel, desktop && styles.chartWide]} testID="plant-evidence-chart">
        <Text accessibilityRole="header" style={styles.panelTitle}>Sensor trends</Text>
        <Text style={styles.secondary}>{period === 'live' ? 'Recent measured samples' : metric.short + ' · ' + (selectedPeriod?.label ?? '')}</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.metrics}>
          {orderedMetrics.map(item => <PressableScale key={item.key} accessibilityRole="button" accessibilityState={{ selected: item.key === metric.key }}
            style={[styles.option, item.key === metric.key && styles.selected]} onPress={() => setMetricKey(item.key)}>
            <Text style={styles.controlLabel}>{item.short}</Text>
          </PressableScale>)}
        </ScrollView>
        {period === 'live' && sensorSet ? <RecentDeviceChart sensorSet={sensorSet} metric={metric} date={selectedLog?.dateString} onDate={selectDate} />
          : <TrendChart points={points} metric={metric} selectedDate={selectedLog?.dateString} onDate={selectDate}
              target={showTarget ? target : null} />}
        {showTarget && points.some(point => Number.isFinite(point.value)) && <Text style={styles.secondary}>
          {savedTarget ? 'Target on ' + dateLabel(selectedLog.dateString) : 'Current target'} · {formatReading(target.min, metric)}–{formatReading(target.max, metric)}
        </Text>}
      </View>}

      <View style={[styles.panel, desktop && showChart && styles.recordWide]} testID="plant-evidence-selection">
        <Text accessibilityRole="header" style={styles.panelTitle}>{selectedLog ? dateLabel(selectedLog.dateString) + ' log' : 'Selected log'}</Text>
        {selectedLog ? <>
          {photo ? <PressableScale accessibilityRole="button" accessibilityLabel="Open saved photo" onPress={() => onInspectPhoto(photo, selectedLog)} style={styles.photo}>
            <SafeImage source={{ uri: photo.imageUrl }} useFallback={false} resizeMode="cover" style={StyleSheet.absoluteFill} />
          </PressableScale> : <View style={styles.photoEmpty}><ImageOff size={20} color={theme.textMuted} /><Text style={styles.secondary}>No photo attached</Text></View>}
          {photos.length > 1 && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.metrics}>
            {photos.slice(1).map((item, index) => <PressableScale key={item.id} accessibilityRole="button" accessibilityLabel={'Open saved photo ' + (index + 2)}
              onPress={() => onInspectPhoto(item, selectedLog)} style={styles.thumbnail}>
              <SafeImage source={{ uri: item.imageUrl }} useFallback={false} resizeMode="cover" style={StyleSheet.absoluteFill} />
            </PressableScale>)}
          </ScrollView>}
          {selectedLog.notes ? <Text style={styles.note}>{selectedLog.notes}</Text> : null}
          <View style={styles.recordLine}><Text style={styles.secondary}>Stage</Text><Text style={styles.reading}>{selectedLog.stage || '—'}</Text></View>
          {summaryMetrics.map(item => <View key={item.key} style={styles.recordLine}><Text style={styles.secondary}>{item.short}</Text>
            <Text style={styles.reading}>{formatReading(selectedLog.readings?.[item.key], item)}</Text></View>)}
          <PressableScale accessibilityRole="button" onPress={() => onDownload(selectedLog)} style={styles.textAction}>
            <Download size={16} color={theme.primary} /><Text style={styles.linkLabel}>Download day</Text>
          </PressableScale>
        </> : <Text style={styles.secondary}>Add a log to save an observation or photo.</Text>}
      </View>
    </View>

    <View style={styles.panel} testID="plant-evidence-entries">
      <View style={styles.entriesHeader}><Text accessibilityRole="header" style={styles.panelTitle}>Recent entries</Text>
        <PressableScale accessibilityRole="button" onPress={onDetails} style={styles.textAction}><Text style={styles.linkLabel}>All records</Text><ChevronRight size={16} color={theme.primary} /></PressableScale>
      </View>
      {!logs.length && <Text style={styles.secondary}>No saved logs in this period.</Text>}
      {desktop && logs.length > 0 && <View style={styles.entryRow}>
        <Text style={[styles.secondary, styles.dateColumn]}>Date</Text><Text style={[styles.secondary, styles.noteColumn]}>Note</Text>
        <Text style={[styles.secondary, styles.stageColumn]}>Stage</Text>
        {summaryMetrics.map(item => <Text key={item.key} style={[styles.secondary, styles.metricColumn]}>{item.short}</Text>)}
        <View style={{ width: 16 }} />
      </View>}
      {(showAllEntries ? logs : logs.slice(0, 8)).map(log => <PressableScale key={log.id} accessibilityRole="button"
        accessibilityLabel={'View log for ' + dateLabel(log.dateString)} accessibilityState={{ selected: log.id === selectedLog?.id }}
        onPress={() => setSelectedDate(log.dateString)} style={[styles.entryRow, log.id === selectedLog?.id && styles.selected]}>
        <Text style={[styles.reading, styles.dateColumn]}>{dateLabel(log.dateString)}</Text>
        <Text numberOfLines={1} style={[styles.note, styles.noteColumn]}>{log.notes || (log.photos?.length ? 'Photo log' : 'Sensor record')}</Text>
        {desktop && <><Text numberOfLines={1} style={[styles.secondary, styles.stageColumn]}>{log.stage}</Text>
          {summaryMetrics.map(item => <Text key={item.key} style={[styles.reading, styles.metricColumn]}>{formatReading(log.readings?.[item.key], item)}</Text>)}</>}
        <ChevronRight size={16} color={theme.primary} />
      </PressableScale>)}
    </View>
  </View>;
}

function createStyles(theme, desktop) {
  const edge = { borderWidth: 1, borderColor: theme.borderStrong, backgroundColor: theme.surface };
  const button = { ...edge, minHeight: 44, flexDirection: 'row', gap: spacing.sm, alignItems: 'center', borderRadius: borderRadius.md, paddingHorizontal: spacing.sm };
  const serif = Platform.select({ web: 'Fraunces, Georgia, serif', ios: 'Georgia', android: 'serif' });
  return StyleSheet.create({
    workspace: { gap: spacing.md },
    heading: { gap: spacing.xs },
    title: { fontFamily: serif, fontSize: desktop ? 54 : 34, lineHeight: desktop ? 60 : 42, color: theme.text, fontWeight: '700' },
    secondary: { ...typography.bodySmall, color: theme.textSecondary },
    toolbar: { flexDirection: desktop ? 'row' : 'column', justifyContent: 'space-between', gap: spacing.sm },
    selectors: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, flexShrink: 1 },
    control: { ...button, flexShrink: 1, minWidth: 145, maxWidth: 230, flexGrow: 1 },
    controlLabel: { ...typography.bodySmall, color: theme.text, flexShrink: 1, fontWeight: '600' },
    actions: { flexDirection: 'row', gap: spacing.sm },
    action: { ...button, paddingHorizontal: spacing.md },
    primaryAction: { backgroundColor: theme.primary, borderColor: theme.primary },
    primaryLabel: { ...typography.bodySmall, fontWeight: '700', color: theme.adapt('#111914', '#FFFFFF') },
    periodOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    option: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.sm, borderRadius: borderRadius.md },
    selected: { backgroundColor: theme.activeTint },
    evidence: { gap: spacing.md },
    evidenceWide: { flexDirection: 'row', alignItems: 'stretch' },
    panel: { ...edge, padding: desktop ? spacing.lg : spacing.md, borderRadius: borderRadius.xl, gap: spacing.sm, minWidth: 0 },
    chartWide: { flex: 2 },
    recordWide: { flex: 1 },
    panelTitle: { ...typography.h3, color: theme.text },
    metrics: { flexDirection: 'row', gap: spacing.xs },
    photo: { height: desktop ? 150 : 175, overflow: 'hidden', borderRadius: borderRadius.md, backgroundColor: theme.surfaceLight },
    thumbnail: { width: 64, height: 48, overflow: 'hidden', borderRadius: borderRadius.sm, backgroundColor: theme.surfaceLight },
    photoEmpty: { minHeight: 70, flexDirection: 'row', gap: spacing.sm, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.surfaceLight, borderRadius: borderRadius.md },
    note: { ...typography.bodySmall, color: theme.text },
    recordLine: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: spacing.sm },
    reading: { ...typography.bodySmall, color: theme.text, fontWeight: '700' },
    textAction: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    linkLabel: { ...typography.bodySmall, fontWeight: '700', color: theme.primary },
    entriesHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    entryRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.sm, borderTopWidth: 1, borderTopColor: theme.border },
    dateColumn: { width: desktop ? 88 : 65 },
    noteColumn: { flex: 2, minWidth: 0 },
    stageColumn: { flex: 1, minWidth: 0 },
    metricColumn: { flex: 0.9, minWidth: 0 },
  });
}
