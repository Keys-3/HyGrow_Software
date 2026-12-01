import React, { useMemo } from 'react';
import {
  ScrollView,
  View,
  Text,
  StyleSheet,
  Platform,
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

import { sensorNote, SENSOR_HEALTH_KEYS } from '../../../src/utils/telemetry';
import { canonicalSensorChannel, isSensorEnabled } from '../../../src/utils/sensorPreferences';
import ChartWidget from '../../../src/components/ChartWidget';
import { useMultiSensorSets } from '../../../src/hooks/useMultiSensorSets';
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

export default function SensorDetailScreen() {
  const { sensorId } = useLocalSearchParams();
  const sensorPreferences = useAppStore((state) => state.farmerFeatures?.sensors);
  const channel = typeof sensorId === 'string' ? canonicalSensorChannel(sensorId) : undefined;
  if (!channel || !isSensorEnabled(channel, sensorPreferences)) {
    return <Redirect href="/dashboard" />;
  }
  return <SensorDetail sensorId={channel} />;
}

function SensorDetail({ sensorId }) {
  const router = useRouter();
  const themeColors = useThemeColors();
  const styles = useMemo(() => createStyles(themeColors), [themeColors]);

  const { activeSet, activeTelemetry: current, history, stale, error, loading, isLastKnown, source } = useMultiSensorSets();

  if (current?.sensorStatus?.[SENSOR_HEALTH_KEYS[sensorId]]?.enabled === false) return <Redirect href="/dashboard" />;
  const config = SENSOR_CONFIG[sensorId];

  const threshold = activeSet?.thresholds?.[sensorId];
  const IconComponent = SENSOR_ICONS[sensorId] || Activity;

  const values = history.map((item) => item?.[sensorId]);
  const labels = history.map((item, index) =>
    index % 4 === 0 ? item.time : ''
  );

  const currentValue = current?.[sensorId] ?? null;

  const validValues = values.filter(
    (value) => typeof value === 'number' && Number.isFinite(value)
  );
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

  const isWithinThreshold =
    typeof currentValue === 'number' &&
    threshold &&
    currentValue >= threshold.min &&
    currentValue <= threshold.max;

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
              { backgroundColor: (config.color || themeColors.primary) + '15' },
            ]}
          >
            <IconComponent
              size={13}
              color={config.color || themeColors.primary}
            />
            <Text
              style={[
                styles.sensorPillText,
                { color: config.color || themeColors.primary },
              ]}
            >
              CHANNEL TELEMETRY
            </Text>
          </View>
        </View>

        <Text accessibilityRole="header" style={styles.headerTitle}>{config.label}</Text>
        {activeSet && <Text style={styles.headerDesc}>{activeSet.crop}</Text>}
      </View>

      {/* Hero Value Card */}
      <View style={styles.valueCard}>
        <View
          style={[
            styles.valueAccent,
            { backgroundColor: config.color || themeColors.primary },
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
            <Text style={[styles.currentValue, { color: config.color || themeColors.primary }]}>{display(currentValue)}</Text>
            {hasCurrentValue ? <Text style={styles.currentUnit}>{config.unit}</Text> : null}
          </View>
        )}

        {threshold && hasCurrentValue && (
          <View style={styles.thresholdStatusRow}>
            {isWithinThreshold ? (
              <CheckCircle2 size={14} color={themeColors.success} />
            ) : (
              <AlertCircle size={14} color={themeColors.warning} />
            )}
            <Text style={styles.thresholdStatusText}>
              Target {threshold.min} – {threshold.max} {config.unit}{' '}
              {isWithinThreshold ? '(Optimal)' : '(Outside target)'}
            </Text>
          </View>
        )}
        {sensorId === 'waterLevel' && activeSet?.deviceId && (
          <PressableScale accessibilityRole="button" style={styles.backButton} onPress={() => router.push({
            pathname: '/manage-devices', params: { calibrationDeviceId: activeSet.deviceId },
          })}>
            <ExternalLink size={16} color={themeColors.text} />
            <Text style={styles.backText}>Calibrate in Web Doctor</Text>
          </PressableScale>
        )}
      </View>

      {/* Error Callout */}
      {Boolean(error) && !firstLoad && (
        <View style={styles.errorBanner}>
          <AlertCircle size={16} color={themeColors.danger} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}

      {/* Chart Widget */}
      <View style={styles.chartContainer}>
        <ChartWidget
          title={`${config.label} trend`}
          data={values}
          labels={labels}
          color={config.color}
          unit={config.unit}
        />
      </View>

      {/* Statistics Grid */}
      <Text style={styles.sectionTitle}>Reading statistics</Text>
      <View style={styles.statsGrid}>
        <View style={styles.statCard}>
          <View style={styles.statIconRow}>
            <TrendingDown size={14} color={themeColors.textSecondary} />
            <Text style={styles.statLabel}>Minimum</Text>
          </View>
          <Text style={styles.statValue}>
            {display(stats.min)} {config.unit}
          </Text>
        </View>

        <View style={styles.statCard}>
          <View style={styles.statIconRow}>
            <Activity size={14} color={themeColors.primary} />
            <Text style={styles.statLabel}>Average</Text>
          </View>
          <Text style={[styles.statValue, { color: themeColors.primary }]}>
            {display(stats.avg)} {config.unit}
          </Text>
        </View>

        <View style={styles.statCard}>
          <View style={styles.statIconRow}>
            <TrendingUp size={14} color={themeColors.textSecondary} />
            <Text style={styles.statLabel}>Maximum</Text>
          </View>
          <Text style={styles.statValue}>
            {display(stats.max)} {config.unit}
          </Text>
        </View>
      </View>

      {/* Recommended Thresholds */}
      {threshold && (
        <>
          <Text style={styles.sectionTitle}>Sensor targets</Text>
          <View style={styles.thresholdCard}>
            <View style={styles.thresholdRow}>
              <Text style={styles.thresholdLabel}>Minimum target</Text>
              <Text style={styles.thresholdValue}>
                {threshold.min} {config.unit}
              </Text>
            </View>
            <View style={styles.thresholdDivider} />
            <View style={styles.thresholdRow}>
              <Text style={styles.thresholdLabel}>Maximum target</Text>
              <Text style={styles.thresholdValue}>
                {threshold.max} {config.unit}
              </Text>
            </View>
            <View style={styles.thresholdDivider} />
            <View style={styles.thresholdRow}>
              <Text style={styles.thresholdLabel}>Reading status</Text>
              <Text
                style={[
                  styles.thresholdValue,
                  { color: !hasCurrentValue ? themeColors.textSecondary : isWithinThreshold ? themeColors.success : themeColors.warning },
                ]}
              >
                {!hasCurrentValue ? 'No reading' : isWithinThreshold ? 'In range' : 'Outside target'}
              </Text>
            </View>
          </View>
        </>
      )}

    </ScrollView>
  );
}

const createStyles = (theme) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: 'transparent',
    },
    center: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'transparent',
    },
    content: {
      padding: spacing.lg,
      paddingTop: 56,
      paddingBottom: 48,
      width: '100%',
      maxWidth: 1120,
      alignSelf: 'center',
    },
    backButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: theme.surface,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs,
      borderRadius: borderRadius.full,
      alignSelf: 'flex-start',
      marginBottom: spacing.lg,
      borderWidth: 1,
      borderColor: theme.border,
    },
    backText: {
      ...typography.bodySmall,
      color: theme.text,
      fontWeight: '600',
    },
    header: {
      marginBottom: spacing.lg,
    },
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
      padding: spacing.xl,
      marginBottom: spacing.xl,
      borderWidth: 1,
      borderColor: theme.border,
      overflow: 'hidden',
      position: 'relative',
      ...Platform.select({
        web: {
          boxShadow: '0 4px 16px rgba(0, 0, 0, 0.25)',
        },
      }),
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
      gap: 8,
      marginVertical: spacing.xs,
    },
    currentValue: {
      fontSize: 48,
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
      borderTopColor: theme.borderLight,
    },
    thresholdStatusText: {
      ...typography.caption,
      color: theme.textSecondary,
      fontWeight: '500',
    },
    errorBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      backgroundColor: theme.danger + '15',
      padding: spacing.md,
      borderRadius: borderRadius.md,
      marginBottom: spacing.lg,
      borderWidth: 1,
      borderColor: theme.danger + '30',
    },
    errorText: {
      ...typography.bodySmall,
      color: theme.danger,
      flex: 1,
    },
    chartContainer: {
      backgroundColor: theme.surface,
      borderRadius: borderRadius.xl,
      padding: spacing.lg,
      marginBottom: spacing.xl,
      borderWidth: 1,
      borderColor: theme.border,
      ...Platform.select({
        web: {
          boxShadow: '0 4px 16px rgba(0, 0, 0, 0.25)',
        },
      }),
    },
    sectionTitle: {
      ...typography.h3,
      color: theme.text,
      marginBottom: spacing.md,
      fontWeight: '700',
    },
    statsGrid: {
      flexDirection: 'row',
      gap: spacing.sm,
      marginBottom: spacing.xl,
    },
    statCard: {
      flex: 1,
      backgroundColor: theme.surface,
      borderRadius: borderRadius.lg,
      padding: spacing.md,
      borderWidth: 1,
      borderColor: theme.border,
      ...Platform.select({
        web: {
          boxShadow: '0 4px 16px rgba(0, 0, 0, 0.25)',
        },
      }),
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
    },
    statValue: {
      ...typography.body,
      fontWeight: '700',
      color: theme.text,
    },
    thresholdCard: {
      backgroundColor: theme.surface,
      borderRadius: borderRadius.lg,
      padding: spacing.lg,
      borderWidth: 1,
      borderColor: theme.border,
      ...Platform.select({
        web: {
          boxShadow: '0 4px 16px rgba(0, 0, 0, 0.25)',
        },
      }),
    },
    thresholdRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingVertical: spacing.xs,
    },
    thresholdDivider: {
      height: 1,
      backgroundColor: theme.borderLight,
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
