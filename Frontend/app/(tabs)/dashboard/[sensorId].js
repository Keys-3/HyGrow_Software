import React, { useMemo, useState } from 'react';
import {
  ScrollView,
  View,
  Text,
  StyleSheet,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowLeft,
  Thermometer,
  Droplets,
  Sun,
  Wind,
  FlaskConical,
  Gauge,
  TrendingDown,
  TrendingUp,
  Activity,
  AlertCircle,
  CheckCircle2,
  ExternalLink,
} from 'lucide-react-native';

import { alertEligible, sensorNote, SENSOR_HEALTH_KEYS } from '../../../src/utils/telemetry';
import { dashboardTrendPoints, recentDashboardHistory } from '../../../src/utils/dashboardTelemetry';
import { canonicalSensorChannel, isSensorEnabled } from '../../../src/utils/sensorPreferences';
import SensorTrend from '../../../src/components/SensorTrend';
import { TrendChartPicker, TrendPie } from '../../../src/components/TrendPie';
import { useAccountWorkspace } from '../../../src/components/AccountWorkspace';
import { useMultiSensorSets } from '../../../src/hooks/useMultiSensorSets';
import { isPlantDay, targetStatus } from '../../../src/utils/plantThresholds';
import { criticalSensorAdvice } from '../../../src/utils/criticalSensorAdvice';
import useAppStore from '../../../src/store/useAppStore';
import {
  useThemeColors,
  spacing,
  borderRadius,
  typography,
} from '../../../src/theme/theme';
import PressableScale from '../../../src/components/PressableScale';
import StatusBadge from '../../../src/components/StatusBadge';
import SkeletonLoader from '../../../src/components/SkeletonLoader';

import {
  SENSOR_CONFIG,
} from '../../../src/utils/constants';

const SENSOR_ICONS = {
  temperature: Thermometer,
  humidity: Droplets,
  waterTemp: Droplets,
  ph: FlaskConical,
  tds: Gauge,
  waterLevel: Droplets,
  lightIntensity: Sun,
  vpd: Wind,
};
const panelProps = Platform.OS === 'web' ? { dataSet: { hygrowPanel: 'true' } } : {};

export default function SensorDetailScreen() {
  const { sensorId, deviceId } = useLocalSearchParams();
  const workspace = useAccountWorkspace();
  const ownPreferences = useAppStore((state) => state.farmerFeatures?.sensors);
  const sensorPreferences = workspace ? workspace.account.sensors : ownPreferences;
  const channel = typeof sensorId === 'string' ? canonicalSensorChannel(sensorId) : undefined;
  if (!channel || !isSensorEnabled(channel, sensorPreferences)) {
    return <Redirect href="/dashboard" />;
  }
  return <SensorDetail key={channel} sensorId={channel} deviceId={typeof deviceId === 'string' ? deviceId : undefined} />;
}

function SensorDetail({ sensorId, deviceId }) {
  const router = useRouter();
  const themeColors = useThemeColors();
  const [chartType, setChartType] = useState('line');
  const { width, fontScale } = useWindowDimensions();
  const wide = width >= 1000 * Math.max(1, fontScale);
  const compact = width < 600;
  const stackStats = width < 340 * Math.max(1, fontScale);
  const styles = useMemo(() => createStyles(themeColors, wide, compact, stackStats), [themeColors, wide, compact, stackStats]);

  const { activeSet, activeTelemetry: current, history, stale, error, loading, isLastKnown, source, targetContext } = useMultiSensorSets(deviceId);
  const recent = useMemo(() => recentDashboardHistory(history), [history]);
  const points = useMemo(() => dashboardTrendPoints(recent, sensorId), [recent, sensorId]);
  const piePoints = useMemo(() => points.map((point, index) => ({ ...point, observedAt: recent[index].point.observedAt })), [points, recent]);
  const targetHours = useMemo(() => targetContext && new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit', hourCycle: 'h23', timeZone: targetContext.timeZone,
  }), [targetContext?.timeZone]);

  if (current?.sensorStatus?.[SENSOR_HEALTH_KEYS[sensorId]]?.enabled === false) return <Redirect href="/dashboard" />;
  const config = SENSOR_CONFIG[sensorId];
  const sensorColor = themeColors.sensor?.[sensorId] ?? config.color ?? themeColors.primary;

  const threshold = (targetContext?.thresholds ?? activeSet?.thresholds)?.[sensorId];
  const rangeFor = ({ observedAt }) => {
    if (!targetContext || !targetHours) return threshold;
    if (!Number.isFinite(observedAt)) return undefined;
    const { day, night, dayStartHour, nightStartHour } = targetContext;
    return (isPlantDay(new Date(observedAt), targetHours, dayStartHour, nightStartHour) ? day : night)[sensorId];
  };
  const plotHeight = compact ? 180 : wide ? 320 : 224;
  const IconComponent = SENSOR_ICONS[sensorId] || Activity;

  const currentValue = current?.[sensorId] ?? null;

  const validValues = points.flatMap(({ value }) => value === null ? [] : [value]);
  const stats = validValues.length
    ? {
        min: Math.min(...validValues),
        max: Math.max(...validValues),
        avg: validValues.reduce((a, b) => a + b, 0) / validValues.length,
      }
    : { min: null, max: null, avg: null };

  const display = (value) =>
    typeof value === 'number' ? value.toFixed(1) : '—';

  const firstLoad = loading && source === 'unavailable';
  const note = source === 'unavailable' ? firstLoad ? 'Loading' : 'No reading' : sensorNote(current, sensorId, stale);
  const hasCurrentValue = typeof currentValue === 'number';
  let statusType = 'neutral';
  if (note.toLowerCase().includes('optimal') || note.toLowerCase().includes('normal')) {
    statusType = 'success';
  } else if (
    note.toLowerCase().includes('high') ||
    note.toLowerCase().includes('low') ||
    note.toLowerCase().includes('warning')
  ) {
    statusType = 'warning';
  } else if (
    note.toLowerCase().includes('critical') ||
    note.toLowerCase().includes('error')
  ) {
    statusType = 'danger';
  }

  const rangeStatus = targetStatus(stale || isLastKnown ? null : currentValue, threshold);
  const rangeLabel = { normal: 'Optimal', warning: 'Warning', critical: 'Critical', unknown: 'No fresh reading' }[rangeStatus];
  const rangeColor = { normal: themeColors.success, warning: themeColors.warning, critical: themeColors.danger,
    unknown: themeColors.textSecondary }[rangeStatus];
  const lowOnly = sensorId === 'waterLevel' || (sensorId === 'lightIntensity' && targetContext?.period === 'day');
  const highOnly = sensorId === 'lightIntensity' && targetContext?.period === 'night';
  const advice = criticalSensorAdvice(sensorId, currentValue, threshold,
    !stale && !isLastKnown && source !== 'unavailable' && alertEligible(current, sensorId));
  const adviceCard = advice && <View style={styles.adviceCard} testID="critical-sensor-steps" {...panelProps}>
    <Text accessibilityRole="header" style={styles.adviceTitle}>{advice.direction === 'low' ? 'Bring this reading up' : 'Bring this reading down'}</Text>
    <Text style={styles.adviceText}>{display(currentValue)} {config.unit} is {advice.direction === 'low' ? 'below' : 'above'} the crop target.</Text>
    {advice.steps.map((step, index) => <Text key={step} style={styles.adviceText}>{index + 1}. {step}</Text>)}
    <Text style={styles.adviceText}>Recheck the live reading after the system settles before making another adjustment.</Text>
  </View>;

  const latestCard = (
    <View style={styles.valueCard} testID="sensor-detail-reading" {...panelProps}>
      <View
        style={[
          styles.valueAccent,
          { backgroundColor: sensorColor },
        ]}
      />
      <View style={styles.valueCardHeader}>
        <Text style={styles.valueLabel}>{isLastKnown ? 'Last saved reading' : 'Latest reading'}</Text>
        <StatusBadge label={note} status={statusType} size="sm" />
      </View>

      {firstLoad ? (
        <View accessibilityLiveRegion="polite" accessibilityState={{ busy: true }} style={styles.valueMainRow}>
          <SkeletonLoader width={120} height={48} />
        </View>
      ) : (
        <View style={styles.valueMainRow}>
          <Text style={[styles.currentValue, { color: sensorColor }]}>{display(currentValue)}</Text>
          {hasCurrentValue ? <Text style={styles.currentUnit}>{config.unit}</Text> : null}
        </View>
      )}

      {threshold && rangeStatus !== 'unknown' && (
        <View style={styles.thresholdStatusRow}>
          {rangeStatus === 'normal' ? (
            <CheckCircle2 size={14} color={themeColors.success} />
          ) : (
            <AlertCircle size={14} color={rangeColor} />
          )}
          <Text style={styles.thresholdStatusText}>
            Target {threshold.min} – {threshold.max} {config.unit}{' '}
            ({rangeLabel})
          </Text>
        </View>
      )}
      {sensorId === 'waterLevel' && activeSet?.deviceId && (
        <PressableScale accessibilityRole="button" style={[styles.backButton, styles.calibrateButton]} onPress={() => router.push({
          pathname: '/manage-devices/[deviceId]', params: { deviceId: activeSet.deviceId, view: 'calibration', returnTo: 'dashboard' },
        })}>
          <ExternalLink size={16} color={themeColors.text} />
          <Text style={styles.backText}>Calibrate in Web Doctor</Text>
        </PressableScale>
      )}
    </View>
  );

  const chartCard = (
    <View style={styles.chartContainer} testID="sensor-detail-chart" {...panelProps}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>{config.label} trend</Text>
      <TrendChartPicker value={chartType} onChange={setChartType} />
      {firstLoad ? <SkeletonLoader height={plotHeight} /> : chartType === 'pie' ? <>
        <TrendPie points={piePoints} label={config.label} rangeFor={rangeFor} testID="sensor-detail-pie" minHeight={plotHeight} />
        {validValues.length > 0 && <Text style={styles.thresholdLabel}>Recent samples compared with configured day and night targets.</Text>}
      </> : <SensorTrend readings={points} color={sensorColor} unit={config.unit} plotHeight={plotHeight} />}
    </View>
  );

  const sensorSummary = (
    <View style={styles.summary}>
      <View style={styles.detailColumn}>
        <Text style={styles.sectionTitle}>Reading statistics</Text>
        <View style={styles.statsGrid} testID="sensor-detail-stats">
          <View style={styles.statCard} {...panelProps}>
            <View style={styles.statIconRow}>
              <TrendingDown size={14} color={themeColors.textSecondary} />
              <Text style={styles.statLabel}>Minimum</Text>
            </View>
            <Text style={styles.statValue}>
              {display(stats.min)} {config.unit}
            </Text>
          </View>

          <View style={styles.statCard} {...panelProps}>
            <View style={styles.statIconRow}>
              <Activity size={14} color={themeColors.accent} />
              <Text style={styles.statLabel}>Average</Text>
            </View>
            <Text style={[styles.statValue, { color: themeColors.accent }]}>
              {display(stats.avg)} {config.unit}
            </Text>
          </View>

          <View style={styles.statCard} {...panelProps}>
            <View style={styles.statIconRow}>
              <TrendingUp size={14} color={themeColors.textSecondary} />
              <Text style={styles.statLabel}>Maximum</Text>
            </View>
            <Text style={styles.statValue}>
              {display(stats.max)} {config.unit}
            </Text>
          </View>
        </View>
      </View>

      {threshold && (
        <View style={styles.detailColumn}>
          <Text style={styles.sectionTitle}>{targetContext ? (targetContext.period === 'day' ? 'Day targets' : 'Night targets') : 'Sensor targets'}</Text>
          <View style={styles.thresholdCard} {...panelProps}>
            {!highOnly && <View style={styles.thresholdRow}>
              <Text style={styles.thresholdLabel}>Minimum target</Text>
              <Text style={styles.thresholdValue}>
                {threshold.min} {config.unit}
              </Text>
            </View>}
            {!highOnly && !lowOnly && <View style={styles.thresholdDivider} />}
            {!lowOnly && <View style={styles.thresholdRow}>
              <Text style={styles.thresholdLabel}>Maximum target</Text>
              <Text style={styles.thresholdValue}>
                {threshold.max} {config.unit}
              </Text>
            </View>}
            <View style={styles.thresholdDivider} />
            <View style={styles.thresholdRow}>
              <Text style={styles.thresholdLabel}>Reading status</Text>
              <Text
                style={[
                  styles.thresholdValue,
                  { color: rangeColor },
                ]}
              >
                {rangeLabel}
              </Text>
            </View>
          </View>
        </View>
      )}
    </View>
  );

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* Back Button */}
      <PressableScale
        style={styles.backButton}
        onPress={() => router.canGoBack() ? router.back() : router.replace('/dashboard')}
      >
        <ArrowLeft size={16} color={themeColors.text} />
        <Text style={styles.backText}>Dashboard</Text>
      </PressableScale>

      {/* Header */}
      <View style={styles.header}>
        <View style={styles.badgeRow}>
          <View
            style={[
              styles.sensorPill,
              { backgroundColor: themeColors.isDarkMode ? themeColors.surfaceLight : sensorColor + '15' },
            ]}
          >
            <IconComponent
              size={13}
              color={sensorColor}
            />
            <Text
              style={[
                styles.sensorPillText,
                { color: sensorColor },
              ]}
            >
              CHANNEL TELEMETRY
            </Text>
          </View>
        </View>

        <Text accessibilityRole="header" style={styles.headerTitle}>{config.label}</Text>
        {activeSet && <Text style={styles.headerDesc}>{activeSet.crop}</Text>}
      </View>

      {Boolean(error) && !firstLoad && (
        <View style={styles.errorBanner}>
          <AlertCircle size={16} color={themeColors.danger} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}

      {wide ? (
        <View style={[styles.detailGrid, validValues.length > 0 && styles.growingOverview]} testID="sensor-detail-overview">
          <View style={styles.readingColumn}>
            {latestCard}
            {adviceCard}
            {sensorSummary}
          </View>
          {chartCard}
        </View>
      ) : (
        <>
          {latestCard}
          {adviceCard}
          {chartCard}
          {sensorSummary}
        </>
      )}
    </ScrollView>
  );
}

const createStyles = (theme, wide, compact, stackStats) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: 'transparent',
    },
    content: {
      flexGrow: 1,
      paddingHorizontal: compact ? spacing.md : spacing.lg,
      paddingTop: spacing.md,
      paddingBottom: spacing.xl,
      gap: compact ? spacing.md : spacing.lg,
      width: '100%',
      maxWidth: 1260,
      alignSelf: 'center',
    },
    backButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: theme.surface,
      paddingHorizontal: spacing.md,
      minHeight: 44,
      borderRadius: borderRadius.full,
      alignSelf: 'flex-start',
      borderWidth: 1,
      borderColor: theme.border,
    },
    backText: {
      ...typography.bodySmall,
      color: theme.text,
      fontWeight: '600',
    },
    adviceCard: { padding: spacing.md, gap: spacing.sm, backgroundColor: theme.surface,
      borderWidth: 1, borderColor: theme.dangerBorder, borderRadius: borderRadius.lg },
    adviceTitle: { ...typography.h3, color: theme.text },
    adviceText: { ...typography.body, color: theme.text, lineHeight: 24 },
    calibrateButton: { marginTop: spacing.sm },
    header: { gap: spacing.xs },
    detailGrid: { flexDirection: 'row', gap: spacing.lg },
    growingOverview: { flexGrow: 1 },
    readingColumn: { width: '33%', minWidth: 0, gap: spacing.md },
    summary: { gap: spacing.md },
    detailColumn: { minWidth: 0, gap: spacing.sm },
    badgeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginBottom: spacing.xs,
    },
    sensorPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: spacing.sm,
      paddingVertical: 4,
      borderRadius: borderRadius.full,
    },
    sensorPillText: {
      fontSize: 12,
      fontWeight: '700',
      letterSpacing: 0.8,
    },
    headerTitle: {
      ...typography.h1,
      color: theme.text,
      letterSpacing: -0.5,
      marginTop: 4,
    },
    headerDesc: {
      ...typography.body,
      color: theme.textSecondary,
      marginTop: 4,
    },
    valueCard: {
      backgroundColor: theme.surface,
      borderRadius: borderRadius.xl,
      padding: compact ? spacing.md : spacing.lg,
      minWidth: 0,
      borderWidth: 1,
      borderColor: theme.border,
      overflow: 'hidden',
      position: 'relative',
    },
    valueAccent: {
      position: 'absolute',
      left: 0,
      right: 0,
      top: 0,
      height: 4,
    },
    valueCardHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: spacing.xs,
      marginBottom: spacing.sm,
    },
    valueLabel: {
      ...typography.caption,
      color: theme.textMuted,
      fontWeight: '600',
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    valueMainRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      flexWrap: 'wrap',
      gap: 8,
      marginVertical: spacing.xs,
    },
    currentValue: {
      fontSize: compact ? 40 : 48,
      fontWeight: '800',
      letterSpacing: -1,
    },
    currentUnit: {
      fontSize: 20,
      fontWeight: '600',
      color: theme.textSecondary,
    },
    thresholdStatusRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginTop: spacing.sm,
      paddingTop: spacing.sm,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    thresholdStatusText: {
      ...typography.caption,
      color: theme.textSecondary,
      fontWeight: '500',
      flexShrink: 1,
    },
    errorBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      backgroundColor: theme.danger + '15',
      padding: spacing.md,
      borderRadius: borderRadius.md,
      borderWidth: 1,
      borderColor: theme.danger + '30',
    },
    errorText: {
      ...typography.bodySmall,
      color: theme.danger,
      flex: 1,
    },
    chartContainer: {
      gap: spacing.sm,
      alignSelf: wide ? 'flex-start' : 'stretch',
      flexBasis: wide ? 0 : 'auto',
      flexGrow: 1,
      minWidth: 0,
      backgroundColor: theme.surface,
      borderRadius: borderRadius.xl,
      padding: compact ? 12 : spacing.md,
      borderWidth: 1,
      borderColor: theme.border,
    },
    sectionTitle: {
      ...typography.h3,
      color: theme.text,
      fontWeight: '700',
    },
    statsGrid: {
      flexDirection: stackStats ? 'column' : 'row',
      gap: spacing.sm,
    },
    statCard: {
      flex: stackStats ? undefined : 1,
      minWidth: 0,
      backgroundColor: theme.surface,
      borderRadius: borderRadius.lg,
      padding: compact ? spacing.sm : spacing.md,
      borderWidth: 1,
      borderColor: theme.border,
    },
    statIconRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      marginBottom: 6,
    },
    statLabel: {
      ...typography.caption,
      color: theme.textMuted,
      fontWeight: '600',
      flexShrink: 1,
    },
    statValue: {
      ...typography.body,
      fontWeight: '700',
      color: theme.text,
    },
    thresholdCard: {
      backgroundColor: theme.surface,
      borderRadius: borderRadius.lg,
      padding: compact ? spacing.md : spacing.lg,
      borderWidth: 1,
      borderColor: theme.border,
    },
    thresholdRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: spacing.sm,
      paddingVertical: spacing.xs,
    },
    thresholdDivider: {
      height: 1,
      backgroundColor: theme.border,
      marginVertical: spacing.xs,
    },
    thresholdLabel: {
      ...typography.bodySmall,
      color: theme.textSecondary,
    },
    thresholdValue: {
      ...typography.bodySmall,
      fontWeight: '700',
      color: theme.text,
    },
  });
