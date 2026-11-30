import { useEffect, useMemo, useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { CalendarDays, ChevronDown, ChevronRight, Download, Droplet, ImageOff, MapPin, Plus, Sprout, StickyNote, Thermometer, Zap } from 'lucide-react-native';
import Svg, { Circle, Line, Path, Rect, Text as SvgText } from 'react-native-svg';

import { PressableScale } from './PressableScale';
import SafeImage from './SafeImage';
import useSensorData from '../hooks/useSensorData';
import { borderRadius, spacing, typography, useThemeColors } from '../theme/theme';
import { getFarmDateString, getPlantTargets } from '../utils/plantThresholds';
import { getEffectiveSetTelemetry } from '../utils/sensorSets';
import { getCropImage } from '../utils/cropImages';
import { estimateCropStage } from '../utils/cropStages';
import { alertEligible, shouldBreakTelemetryTrend } from '../utils/telemetry';
import { smoothTrendPath } from '../utils/sensorTrend';
import { plantTrendPoints } from '../utils/plantTrendPoints';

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

const metricIcons = { ph: Droplet, temperature: Thermometer, tds: Zap };

function getStageLabel(plant, date, timeZone, recordedStage) {
  const plantingDate = plant.plantingDate?.slice(0, 10);
  const day = date || (plant.endedAt ? getFarmDateString(new Date(plant.endedAt), timeZone) : getFarmDateString(new Date(), timeZone));
  const estimate = estimateCropStage({ crop: plant.name, plantingDate, date: day, expectedDays: plant.expectedDays ?? plant.harvestCycleDays });
  if (recordedStage) return estimate ? `Day ${estimate.day} · ${recordedStage}` : recordedStage;
  return estimate ? `Day ${estimate.day} · ${estimate.stage} (estimated)` : undefined;
}

export function PlantLogsHeading({ description = 'Photos, notes, and sensor readings for each crop.' }) {
  const theme = useThemeColors();
  const { width } = useWindowDimensions();
  const styles = useMemo(() => createStyles(theme, width >= 990), [theme, width >= 990]);
  return <View style={styles.heading}>
    <Text accessibilityRole="header" style={styles.title}>Plant logs</Text>
    <Text style={styles.secondary}>{description}</Text>
  </View>;
}

function TrendChart({ points, metric, selectedDate, onDate, target, showSelectedLabel = true }) {
  const theme = useThemeColors();
  const { width: windowWidth } = useWindowDimensions();
  const [layoutWidth, setLayoutWidth] = useState(null);
  const desktop = windowWidth >= 990;
  const width = layoutWidth || (desktop ? 780 : 330);
  const height = desktop ? 286 : 235;
  const measured = points.filter(point => Number.isFinite(point.value));
  if (!measured.length) return <View style={{ minHeight: 160, justifyContent: 'center' }}>
    <Text style={[typography.body, { color: theme.textSecondary }]}>No measured {metric.short} readings in this period.</Text>
  </View>;

  const earliest = measured[0].time;
  const latest = measured.at(-1).time;
  const valueBounds = measured.map(point => point.value);
  const bottom = Math.min(...valueBounds);
  const top = Math.max(...valueBounds);
  const precision = 10 ** -metric.decimals;
  const padding = Math.max((top - bottom) * 0.25, precision * 2);
  const minimum = bottom - padding;
  const maximum = top + padding;
  const visibleTarget = target && target.max >= minimum && target.min <= maximum;
  const xStart = 46;
  const xEnd = Math.max(width - 28, xStart + 1);
  const yStart = 40;
  const yEnd = height - 36;
  const x = timestamp => earliest === latest
    ? (xStart + xEnd) / 2
    : xStart + (timestamp - earliest) / (latest - earliest) * (xEnd - xStart);
  const y = value => yEnd - (value - minimum) / (maximum - minimum) * (yEnd - yStart);
  const segments = [];
  let segment;
  for (const point of points) {
    if (point.breakBefore) segment = undefined;
    if (!Number.isFinite(point.value)) { segment = undefined; continue; }
    if (!segment) { segment = []; segments.push(segment); }
    segment.push({ x: x(point.time), y: y(point.value) });
  }
  const trace = segments.map(smoothTrendPath).join(' ');
  const selected = measured.filter(point => point.date === selectedDate).at(-1);
  const byDay = [...new Map(measured.map(point => [point.date, point])).values()];
  const labelPoints = byDay.length > 1 && measured.some(point => point.withinDay) ? byDay : measured;
  const labels = labelPoints.length <= (desktop ? 7 : 4)
    ? labelPoints
    : [labelPoints[0], labelPoints[Math.floor(labelPoints.length / 2)], labelPoints.at(-1)];
  const selectedX = selected ? x(selected.time) : 0;
  const hasGaps = segments.length > 1;
  const calloutWidth = selected ? Math.max(52, selected.label.length * 8 + 18) : 0;
  const calloutX = Math.min(xEnd - calloutWidth, Math.max(xStart, selectedX - calloutWidth / 2));
  const calloutY = selected ? Math.max(4, y(selected.value) - 41) : 0;

  return <View onLayout={event => {
    const next = Math.round(event.nativeEvent.layout.width);
    if (next > 110) setLayoutWidth(next);
  }} style={{ width: '100%', alignSelf: 'stretch', minHeight: height }} testID="plant-trend-plot">
    <Svg width="100%" height={height} viewBox={'0 0 ' + width + ' ' + height} accessibilityLabel={metric.short + ' measured trend'}>
      {visibleTarget && <Rect x={xStart} y={y(Math.min(target.max, maximum))} width={xEnd - xStart}
        height={Math.max(1, y(Math.max(target.min, minimum)) - y(Math.min(target.max, maximum)))} fill={theme.successLight} />}
      {visibleTarget && [target.min, target.max].filter(value => value >= minimum && value <= maximum).map(value => <Line key={value} x1={xStart} x2={xEnd} y1={y(value)} y2={y(value)}
        stroke={theme.textMuted} opacity={0.5} strokeDasharray="4 4" />)}
      <Line x1={xStart} x2={xStart} y1={yStart} y2={yEnd} stroke={theme.textMuted} />
      <Line x1={xStart} x2={xEnd} y1={yEnd} y2={yEnd} stroke={theme.textMuted} />
      {[maximum, (maximum + minimum) / 2, minimum].map(value => <ReactAxis key={value}
        position={y(value)} value={value.toFixed(metric.decimals)} xStart={xStart} xEnd={xEnd} theme={theme} />)}
      {selected && <Line x1={selectedX} x2={selectedX} y1={yStart} y2={yEnd} stroke={theme.textMuted} strokeDasharray="3 4" />}
      <Path d={trace} fill="none" stroke={theme.primary} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
      {measured.map(point => <Circle key={point.key} cx={x(point.time)} cy={y(point.value)}
        r={selected === point ? 6 : measured.length < 14 ? 3 : 1.5}
        fill={selected === point ? theme.primary : theme.surface} stroke={theme.primary} strokeWidth={2} />)}
      {labels.map(point => <SvgText key={point.key} x={x(point.time)} y={height - 12} fill={theme.textSecondary} fontSize={11}
        textAnchor={point === labels[0] && labels.length > 1 ? 'start' : point === labels.at(-1) && labels.length > 1 ? 'end' : 'middle'}>{labelPoints === byDay ? dateLabel(point.date) : point.label}</SvgText>)}
      {selected && showSelectedLabel && <>
        <Rect x={calloutX} y={calloutY} width={calloutWidth} height={27} rx={8} fill={theme.primary} />
        <SvgText x={calloutX + calloutWidth / 2} y={calloutY + 17.5} fill={theme.adapt('#111914', '#FFFFFF')}
          textAnchor="middle" fontWeight="700" fontSize={12}>{selected.label}</SvgText>
      </>}
      {onDate && measured.map(point => <Circle key={'select-' + point.key} cx={x(point.time)} cy={y(point.value)}
        r={13} fill="transparent" onPress={() => onDate(point.date)} />)}
    </Svg>
    {hasGaps && <Text style={[typography.bodySmall, { color: theme.textSecondary }]}>Gaps show when readings were unavailable.</Text>}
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
  const points = useMemo(() => {
    const samples = history.filter(point => point.deviceId === deviceId).slice(-50);
    return samples.map((point, index) => ({
      key: point.bootId + '-' + point.sampleSequence + '-' + index,
      time: point.observedAt,
      date: getFarmDateString(new Date(point.observedAt), sensorSet.thresholdPolicy?.timeZone),
      label: new Date(point.observedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', hour12: true }),
      value: alertEligible(point, metric.key, point.observedAt) ? getEffectiveSetTelemetry(point, sensorSet)?.[metric.key] : null,
      breakBefore: index > 0 && shouldBreakTelemetryTrend(samples[index - 1], point),
    }));
  }, [deviceId, history, metric.key, sensorSet]);
  if (loading && !points.length) return <Text style={[typography.body, { color: theme.textSecondary }]}>Loading device readings…</Text>;
  return <TrendChart points={points} metric={metric} selectedDate={date} onDate={onDate} showSelectedLabel={false} />;
}

export default function PlantEvidenceWorkspace({
  plant, sensorSet, logs, allLogs, metrics, period, onPeriod, trendsEnabled, onCrops, onZone,
  onAdd, onExport, onDetails, onInspectPhoto, onDownload, exporting, savedDate, controls,
  canAdd = true, showAllEntries = false, liveEnabled = true, deviceLabel = 'Sensor set', emptyMessage,
}) {
  const theme = useThemeColors();
  const { width } = useWindowDimensions();
  const desktop = width >= 990;
  const phone = width < 600;
  const styles = useMemo(() => createStyles(theme, desktop), [theme, desktop]);
  const [metricKey, setMetricKey] = useState('ph');
  const [selectedDate, setSelectedDate] = useState(null);
  const [periodOpen, setPeriodOpen] = useState(false);
  const [dayOpen, setDayOpen] = useState(false);
  const [metricOpen, setMetricOpen] = useState(false);
  const [expandedDay, setExpandedDay] = useState(null);
  useEffect(() => {
    if (savedDate) { setSelectedDate(savedDate); setExpandedDay(savedDate); }
  }, [savedDate]);
  const selectedLog = logs.find(log => log.dateString === selectedDate) || logs[0];
  const featured = ['ph', 'temperature', 'tds'].flatMap(key => metrics.filter(metric => metric.key === key));
  const summaryMetrics = (featured.length ? featured : metrics).slice(0, 3);
  const orderedMetrics = [...featured, ...metrics.filter(metric => !featured.includes(metric))];
  const metric = orderedMetrics.find(metric => metric.key === metricKey) || orderedMetrics[0];
  const photos = selectedLog?.photos?.filter(photo => photo.imageUrl) ?? [];
  const photo = photos[0];
  const cropImage = plant?.name ? getCropImage(plant.name) ?? (plant.imageUrl ? { uri: plant.imageUrl } : undefined) : undefined;
  const selectedPeriod = EVIDENCE_PERIODS.find(option => option.id === period);
  const showChart = trendsEnabled && metric;
  const sourceLogs = logs.filter(log => !!sensorSet && log.sensorSetId === sensorSet.id);
  const timeZone = plant?.timeZone ?? sensorSet?.thresholdPolicy?.timeZone;
  const timeFormat = useMemo(() => new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', hour12: true, timeZone }), [timeZone]);
  const points = !metric || period === 'live' ? [] : plantTrendPoints(sourceLogs, metric.key, period === '7d')
    .map(point => ({ ...point, label: point.withinDay ? timeFormat.format(point.time) : dateLabel(point.date) }));
  const hasWithinDay = points.some(point => point.withinDay);
  const savedTarget = selectedLog?.sensorSetId === sensorSet?.id ? selectedLog?.thresholdContext?.thresholds?.[metric?.key] : null;
  const target = savedTarget ?? (sensorSet && metric ? getPlantTargets(sensorSet, new Date()).thresholds?.[metric.key] : null);
  const showTarget = period !== 'live' && target && Number.isFinite(target.min) && Number.isFinite(target.max);
  const selectDate = date => { if (logs.some(log => log.dateString === date)) setSelectedDate(date); };
  const recentLogs = showAllEntries ? logs : logs.slice(0, 8);
  const stageLabel = plant && getStageLabel(plant, selectedLog?.dateString, timeZone, selectedLog?.stage);

  const cropSelector = <PressableScale accessibilityRole="button" accessibilityLabel={'Choose crop, ' + (plant?.name || 'No crop selected')}
    onPress={onCrops} disabled={!onCrops} style={phone ? styles.heroControl : styles.control}>
    <Sprout size={17} color={theme.primary} /><Text style={styles.controlLabel} numberOfLines={1}>{plant?.name || 'No crop selected'}</Text>
    {!!onCrops && <ChevronDown size={16} color={theme.textSecondary} />}
  </PressableScale>;
  const deviceSelector = <PressableScale accessibilityRole="button"
    accessibilityLabel={'Change ' + deviceLabel.toLowerCase() + ', ' + (sensorSet?.name || 'Unassigned')} onPress={onZone}
    disabled={!onZone} style={phone && plant ? [styles.heroControl, styles.heroDevice] : styles.control}>
    <MapPin size={17} color={theme.primary} /><Text style={styles.controlLabel} numberOfLines={1}>{sensorSet?.name || 'Choose ' + deviceLabel.toLowerCase()}</Text>
    {!!onZone && <ChevronDown size={16} color={theme.textSecondary} />}
  </PressableScale>;
  const periodSelector = <PressableScale accessibilityRole="button" accessibilityLabel="Choose period" accessibilityState={{ expanded: periodOpen }}
    onPress={() => { setMetricOpen(false); setPeriodOpen(open => !open); }} style={phone ? styles.metricPicker : styles.control}>
    <CalendarDays size={17} color={theme.primary} /><Text style={styles.controlLabel} numberOfLines={1}>{selectedPeriod?.label}</Text><ChevronDown size={16} color={theme.textSecondary} />
  </PressableScale>;
  const periodOptions = periodOpen && <View style={styles.periodOptions}>
    {EVIDENCE_PERIODS.filter(option => option.id !== 'live' || (trendsEnabled && liveEnabled)).map(option =>
      <PressableScale key={option.id} accessibilityRole="button" accessibilityState={{ selected: period === option.id }}
        style={[styles.option, period === option.id && styles.selected]} onPress={() => { setPeriodOpen(false); onPeriod(option.id); }}>
        <Text style={styles.controlLabel}>{option.label}</Text>
      </PressableScale>)}
  </View>;
  const addLog = canAdd && <PressableScale accessibilityRole="button" onPress={onAdd}
    style={[styles.action, styles.primaryAction, phone && [styles.phoneControl, styles.centerAction]]}>
    <Plus size={18} color={theme.adapt('#111914', '#FFFFFF')} /><Text style={styles.primaryLabel}>Add log</Text>
  </PressableScale>;
  const exportRecords = <PressableScale accessibilityRole="button" accessibilityLabel="Export all plant records" disabled={!allLogs.length || exporting}
    onPress={onExport} style={[phone ? styles.textAction : styles.action, (!allLogs.length || exporting) && { opacity: 0.55 }]}>
    <Download size={17} color={theme.primary} /><Text style={phone ? styles.linkLabel : styles.controlLabel}>{exporting ? 'Preparing…' : 'Export'}</Text>
  </PressableScale>;
  const metricOptions = metric && orderedMetrics.map(item => <PressableScale key={item.key} accessibilityRole="button"
    accessibilityState={{ selected: item.key === metric.key }} style={[styles.option, item.key === metric.key && styles.selected]}
    onPress={() => { setMetricKey(item.key); setMetricOpen(false); }}>
    <Text style={styles.controlLabel}>{item.short}</Text>
  </PressableScale>);

  const recordPanel = plant && <View style={phone ? styles.expandedRecord : [styles.panel, desktop && showChart && styles.recordWide]} testID="plant-evidence-selection">
    {!phone && <Text accessibilityRole="header" style={styles.panelTitle}>{selectedLog ? dateLabel(selectedLog.dateString) + ' log' : 'Selected log'}</Text>}
    {photo ? <PressableScale accessibilityRole="button" accessibilityLabel="Open saved photo" onPress={() => onInspectPhoto(photo, selectedLog)} style={styles.photo}>
      <SafeImage source={{ uri: photo.imageUrl }} useFallback={false} resizeMode="cover" style={StyleSheet.absoluteFill} />
    </PressableScale> : !phone && cropImage ? <View testID="plant-crop-reference" style={styles.cropReference}>
      <View style={styles.photo}>
        <SafeImage accessibilityLabel={plant.name + ' crop reference'} source={cropImage} useFallback={false}
          resizeMode="cover" style={StyleSheet.absoluteFill} />
      </View>
      <Text style={styles.secondary}>Crop reference</Text>
    </View> : selectedLog && <View style={styles.photoEmpty}><ImageOff size={20} color={theme.textMuted} />
      <Text style={styles.secondary}>No photo attached</Text>
    </View>}
    {photos.length > 1 && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.metrics}>
      {photos.slice(1).map((item, index) => <PressableScale key={item.id} accessibilityRole="button" accessibilityLabel={'Open saved photo ' + (index + 2)}
        onPress={() => onInspectPhoto(item, selectedLog)} style={styles.thumbnail}>
        <SafeImage source={{ uri: item.imageUrl }} useFallback={false} resizeMode="cover" style={StyleSheet.absoluteFill} />
      </PressableScale>)}
    </ScrollView>}
    {selectedLog?.notes ? <View style={styles.recordLabel}><StickyNote size={17} color={theme.primary} />
      <Text style={[styles.note, styles.noteColumn]}>{selectedLog.notes}</Text>
    </View> : null}
    {(selectedLog || stageLabel) && <View style={styles.recordLine}><View style={styles.recordLabel}><Sprout size={17} color={theme.primary} />
      <Text style={styles.secondary}>Stage</Text></View><Text style={[styles.reading, styles.recordStage]}>{stageLabel || 'Unrecorded'}</Text>
    </View>}
    {selectedLog ? <>
      {(phone ? orderedMetrics.filter(item => Number.isFinite(selectedLog.readings?.[item.key])) : summaryMetrics).map(item => {
        const MetricIcon = metricIcons[item.key];
        return <View key={item.key} style={styles.recordLine}><View style={styles.recordLabel}>
          {MetricIcon && <MetricIcon size={17} color={theme.primary} />}<Text style={styles.secondary}>{item.short}</Text></View>
          <Text style={styles.reading}>{formatReading(selectedLog.readings?.[item.key], item)}</Text></View>;
      })}
      <PressableScale accessibilityRole="button" onPress={() => onDownload(selectedLog)} style={styles.textAction}>
        <Download size={16} color={theme.primary} /><Text style={styles.linkLabel}>Download day</Text>
      </PressableScale>
    </> : <Text style={styles.secondary}>{emptyMessage || (canAdd ? 'Add a log to save an observation or photo.' : 'No log selected.')}</Text>}
  </View>;

  if (!plant) return <View style={styles.workspace} testID="plant-evidence">
    <PlantLogsHeading />
    {(onZone || onCrops) && <View style={styles.selectors}>{onZone && deviceSelector}{onCrops && cropSelector}</View>}
    <View style={styles.panel} testID="plant-evidence-empty">
      <Text accessibilityRole="header" style={styles.panelTitle}>No crop growing</Text>
      <Text style={styles.secondary}>{emptyMessage || 'Start a crop to begin saving daily readings and photos.'}</Text>
      {controls}
    </View>
  </View>;

  return <View style={styles.workspace} testID="plant-evidence">
    <PlantLogsHeading />

    {phone ? <>
      <View style={styles.hero} testID="plant-mobile-crop">
        {cropImage && <View style={styles.heroImage}>
          <SafeImage accessibilityLabel={plant.name + ' crop reference'} source={cropImage} useFallback={false}
            resizeMode="cover" style={StyleSheet.absoluteFill} />
        </View>}
        <View style={styles.heroSelectors}>{cropSelector}{deviceSelector}</View>
        {!allLogs.length && stageLabel && <Text style={styles.heroStage}>{stageLabel}</Text>}
      </View>
      <View style={styles.actions}>
        <PressableScale accessibilityRole="button" accessibilityLabel="Choose saved day" accessibilityState={{ expanded: dayOpen }}
          onPress={() => setDayOpen(open => !open)} disabled={!recentLogs.length} style={[styles.action, styles.phoneControl]}>
          <CalendarDays size={17} color={theme.primary} />
          <Text style={styles.controlLabel} numberOfLines={1}>{selectedLog ? dateLabel(selectedLog.dateString) : 'No saved days'}</Text>
          {!!recentLogs.length && <ChevronDown size={16} color={theme.textSecondary} />}
        </PressableScale>
        {addLog}
      </View>
      {dayOpen && !!recentLogs.length && <View style={styles.periodOptions}>
        {recentLogs.map(log => <PressableScale key={log.id} accessibilityRole="button" accessibilityState={{ selected: log.id === selectedLog?.id }}
          style={[styles.option, log.id === selectedLog?.id && styles.selected]} onPress={() => {
            setSelectedDate(log.dateString);
            setExpandedDay(log.dateString);
            setDayOpen(false);
          }}>
          <Text style={styles.controlLabel}>{dateLabel(log.dateString)}</Text>
        </PressableScale>)}
      </View>}
    </> : <View style={styles.toolbar}>
      <View style={styles.selectors}>
        {cropSelector}{deviceSelector}{periodSelector}
      </View>
      <View style={styles.actions}>{addLog}{exportRecords}</View>
    </View>}
    {!phone && periodOptions}
    {controls}

    <View style={[styles.evidence, desktop && styles.evidenceWide]}>
      {showChart && <View style={[styles.panel, desktop && styles.chartWide]} testID="plant-evidence-chart">
        <View style={styles.chartHeader}>
          <View style={styles.chartHeading}>
            <Text accessibilityRole="header" style={styles.panelTitle}>Sensor trends</Text>
            <Text style={styles.secondary}>{period === 'live' ? 'Recent measured samples' :
              [metric.short + (sensorSet?.name ? ' in ' + sensorSet.name : ''), selectedPeriod?.label, hasWithinDay && '4-hour averages'].filter(Boolean).join(' · ')}</Text>
          </View>
          {phone ? <View style={styles.actions}>
            <PressableScale accessibilityRole="button" accessibilityLabel={'Choose sensor, ' + metric.short}
              accessibilityState={{ expanded: metricOpen }} onPress={() => { setPeriodOpen(false); setMetricOpen(open => !open); }} style={styles.metricPicker}>
              <Text style={styles.controlLabel} numberOfLines={1}>{metric.short}</Text><ChevronDown size={16} color={theme.textSecondary} />
            </PressableScale>
            {periodSelector}
          </View> : <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.metricScroller}
            contentContainerStyle={[styles.metrics, styles.metricTrack]}>{metricOptions}</ScrollView>}
        </View>
        {phone && metricOpen && <View style={styles.periodOptions}>{metricOptions}</View>}
        {phone && periodOptions}
        {period === 'live' && sensorSet ? <RecentDeviceChart sensorSet={sensorSet} metric={metric} date={selectedLog?.dateString} onDate={selectDate} />
          : <TrendChart points={points} metric={metric} selectedDate={selectedLog?.dateString} onDate={selectDate}
              target={showTarget ? target : null} />}
        {showTarget && points.some(point => Number.isFinite(point.value)) && <Text style={styles.secondary}>
          {savedTarget ? 'Target on ' + dateLabel(selectedLog.dateString) : 'Current target'} · {formatReading(target.min, metric)}–{formatReading(target.max, metric)}
        </Text>}
      </View>}

      {!phone && recordPanel}
    </View>

    <View style={styles.panel} testID="plant-evidence-entries">
      <View style={styles.entriesHeader}><Text accessibilityRole="header" style={styles.panelTitle}>Recent entries</Text>
        {allLogs.length > 0 && <View style={styles.entryActions}>
          {phone && exportRecords}
          <PressableScale accessibilityRole="button" onPress={onDetails} style={styles.textAction}>
            <Text style={styles.linkLabel}>{showAllEntries ? 'Recent' : 'All records'}</Text><ChevronRight size={16} color={theme.primary} />
          </PressableScale>
        </View>}
      </View>
      {phone && !showChart && <><View style={styles.actions}>{periodSelector}</View>{periodOptions}</>}
      {!logs.length && <Text style={styles.secondary}>No saved logs in this period.</Text>}
      {desktop && logs.length > 0 && <View style={styles.entryRow}>
        <Text style={[styles.secondary, styles.dateColumn]}>Date</Text><Text style={[styles.secondary, styles.noteColumn]}>Note</Text>
        <Text style={[styles.secondary, styles.stageColumn]}>Stage</Text>
        {summaryMetrics.map(item => <Text key={item.key} style={[styles.secondary, styles.metricColumn]}>{item.short}</Text>)}
        <View style={{ width: 16 }} />
      </View>}
      {recentLogs.map(log => {
        const selected = log.id === selectedLog?.id;
        const expanded = phone && selected && expandedDay === log.dateString;
        const EntryChevron = expanded ? ChevronDown : ChevronRight;
        return <View key={log.id}>
          <PressableScale accessibilityRole="button" accessibilityLabel={'View log for ' + dateLabel(log.dateString)}
            accessibilityState={phone ? { expanded } : { selected }} onPress={() => {
              setSelectedDate(log.dateString);
              if (phone) setExpandedDay(expanded ? null : log.dateString);
            }} style={[styles.entryRow, (phone ? expanded : selected) && styles.selectedEntry]}>
            <Text style={[styles.reading, styles.dateColumn]}>{dateLabel(log.dateString)}</Text>
            <Text numberOfLines={1} style={[styles.note, styles.noteColumn]}>{log.notes || (log.photos?.length ? 'Photo log' : 'Sensor record')}</Text>
            {desktop && <><View style={styles.stageColumn}><Text numberOfLines={1} style={[styles.secondary, !!log.stage && styles.stageChip]}>{log.stage || '—'}</Text></View>
              {summaryMetrics.map(item => <Text key={item.key} style={[styles.reading, styles.metricColumn]}>{formatReading(log.readings?.[item.key], item)}</Text>)}</>}
            <EntryChevron size={16} color={theme.primary} />
          </PressableScale>
          {expanded && recordPanel}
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
    heading: { gap: spacing.xs },
    title: { fontFamily: serif, fontSize: desktop ? 54 : 34, lineHeight: desktop ? 60 : 42, color: theme.text, fontWeight: '700' },
    secondary: { ...typography.bodySmall, color: theme.textSecondary },
    toolbar: { flexDirection: desktop ? 'row' : 'column', justifyContent: 'space-between', gap: spacing.sm },
    selectors: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, flexShrink: 1 },
    control: { ...button, flexShrink: 1, minWidth: 145, maxWidth: 270, flexGrow: 1, paddingHorizontal: spacing.md },
    controlLabel: { ...typography.bodySmall, color: theme.text, flexShrink: 1, fontWeight: '600' },
    actions: { flexDirection: 'row', gap: spacing.sm },
    action: { ...button, paddingHorizontal: spacing.md },
    phoneControl: { flex: 1, minWidth: 0 },
    centerAction: { justifyContent: 'center' },
    hero: { ...edge, borderRadius: borderRadius.xl, overflow: 'hidden' },
    heroImage: { aspectRatio: 1.8, overflow: 'hidden', backgroundColor: theme.surfaceLight },
    heroSelectors: { flexDirection: 'row', backgroundColor: theme.surface },
    heroControl: { flex: 1, minWidth: 0, minHeight: 44, flexDirection: 'row', gap: spacing.xs, alignItems: 'center', paddingHorizontal: spacing.sm },
    heroDevice: { borderLeftWidth: 1, borderLeftColor: theme.border },
    heroStage: { ...typography.bodySmall, color: theme.textSecondary, paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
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
    panelTitle: { ...typography.h3, fontSize: desktop ? 24 : 20, fontWeight: '700', color: theme.text },
    chartHeader: { flexDirection: desktop ? 'row' : 'column', alignItems: desktop ? 'center' : 'stretch', gap: spacing.sm },
    chartHeading: { gap: spacing.xs, flexShrink: 0 },
    metricScroller: { flexGrow: 0, flexShrink: 1, marginLeft: desktop ? 'auto' : 0 },
    metricTrack: { borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.full, paddingHorizontal: spacing.xs },
    metrics: { flexDirection: 'row', gap: spacing.xs },
    metricPicker: { ...button, flex: 1, minWidth: 0 },
    photo: { height: desktop ? 175 : 178, overflow: 'hidden', borderRadius: borderRadius.md, backgroundColor: theme.surfaceLight },
    cropReference: { gap: spacing.xs },
    thumbnail: { width: 64, height: 48, overflow: 'hidden', borderRadius: borderRadius.sm, backgroundColor: theme.surfaceLight },
    photoEmpty: { minHeight: 70, flexDirection: 'row', gap: spacing.sm, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.surfaceLight, borderRadius: borderRadius.md },
    note: { ...typography.bodySmall, color: theme.text },
    recordLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: spacing.sm },
    recordLabel: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    recordStage: { flexShrink: 1, textAlign: 'right' },
    expandedRecord: { gap: spacing.sm, padding: spacing.sm, paddingTop: spacing.md },
    stageChip: { alignSelf: 'flex-start', backgroundColor: theme.activeTint, borderRadius: borderRadius.full, overflow: 'hidden', paddingHorizontal: spacing.sm, paddingVertical: spacing.xs },
    reading: { ...typography.bodySmall, color: theme.text, fontWeight: '700' },
    textAction: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    linkLabel: { ...typography.bodySmall, fontWeight: '700', color: theme.primary },
    entriesHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.xs },
    entryActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    entryRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.sm, borderTopWidth: 1, borderTopColor: theme.border,
      borderLeftWidth: 3, borderLeftColor: 'transparent' },
    selectedEntry: { backgroundColor: theme.activeTint, borderLeftColor: theme.primary, borderRadius: borderRadius.sm },
    dateColumn: { width: desktop ? 88 : 65 },
    noteColumn: { flex: 2, minWidth: 0 },
    stageColumn: { flex: 1, minWidth: 0 },
    metricColumn: { flex: 0.9, minWidth: 0 },
  });
}
