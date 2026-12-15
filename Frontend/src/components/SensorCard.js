import { useMemo } from 'react';
import { View, Text, StyleSheet, Platform } from 'react-native';
import {
  Thermometer,
  Droplets,
  FlaskConical,
  Zap,
  Waves,
  Sun,
  Cloud,
  ThermometerSnow,
  Wind,
} from 'lucide-react-native';
import { useThemeColors, spacing, borderRadius, typography } from '../theme/theme';
import { getStatusColor, getStatusLabel } from '../utils/helpers';
import PressableScale from './PressableScale';
import StatusBadge from './StatusBadge';
import SensorTrend from './SensorTrend';
import { criticalSensorAdvice } from '../utils/criticalSensorAdvice';
import { DASHBOARD_SENSOR_MIN_HEIGHT } from '../utils/dashboardLayout';

const SENSOR_ICONS = {
  temperature: Thermometer,
  humidity: Droplets,
  ph: FlaskConical,
  tds: Zap,
  waterLevel: Waves,
  lightIntensity: Sun,
  vpd: Cloud,
  waterTemp: ThermometerSnow,
  co2: Wind,
};

export default function SensorCard({
  sensorKey,
  active = true,
  tight = false,
  minCardHeight = DASHBOARD_SENSOR_MIN_HEIGHT,
  value,
  displayValue = value,
  unit,
  label,
  color = '#10B981',
  onPress,
  recentReadings = [],
  provenance,
  stale = false,
  switching = false,
  health,
  status,
  thresholds,
  adviceEligible = false,
  compact = false,
}) {
  const theme = useThemeColors('dashboard');
  const styles = useMemo(() => createStyles(theme, compact, tight), [theme, compact, tight]);

  const available = typeof value === 'number' && Number.isFinite(value);
  const range = thresholds?.[sensorKey];
  const statusColor = getStatusColor(status, theme);
  const advice = criticalSensorAdvice(sensorKey, value ?? null, range, adviceEligible && status === 'critical');
  const IconComponent = SENSOR_ICONS[sensorKey] || Thermometer;

  const direction = range && available && (status === 'critical' || status === 'warning')
    ? (value < range.min ? 'Low' : 'High') : null;
  const statusBadge = provenance && available && !switching ? null : (
    <StatusBadge
      label={switching ? 'Switching…' : provenance || (stale ? 'Stale' : health === 'failing' || health === 'error' ? 'Disconnected'
        : health === 'waiting' ? 'Starting' : !available ? 'Offline' : thresholds && !range ? 'Measured' : direction && status === 'warning' ? direction : getStatusLabel(status))}
      status={switching ? 'local' : status === 'normal' ? 'normal' : status === 'warning' ? 'warning' : status === 'critical' ? 'critical' : 'offline'}
      pulse={status === 'normal' && available}
      customColor={!switching && status !== 'normal' ? statusColor : undefined}
      labelColor={theme.text}
    />
  );

  return (
    <PressableScale onPress={onPress} tabIndex={active ? 0 : -1} accessibilityRole="button" accessibilityState={{ busy: switching }}
      testID={`dashboard-sensor-${sensorKey}`} style={styles.cardContainer}>
      <View
        style={[styles.card, {minHeight:minCardHeight}, status === 'critical' && { borderColor: theme.danger }, status === 'warning' && { borderColor: theme.warning }]}
        {...(Platform.OS === 'web' && { dataSet: { hygrowPanel: 'true' } })}
      >
        <View style={styles.header}>
          <View style={styles.sensorLabel}>
            <View style={[styles.iconBadge, { backgroundColor: theme.isDarkMode ? theme.surfaceLight : `${color}18` }]}>
              <IconComponent color={color} size={compact ? 14 : 17} strokeWidth={2.2} />
            </View>
            <Text style={styles.label}>{label}</Text>
          </View>
          {(!compact || tight) && statusBadge}
        </View>

        <View style={tight ? styles.tightBody : styles.body}>
          <View style={styles.valueRow}>
            <View style={styles.reading}>
              <Text style={styles.value}>{available ? displayValue : '--'}</Text>
              {available && unit ? <Text style={styles.unit}>{unit}</Text> : null}
            </View>
            {compact && !tight && statusBadge}
          </View>

          <SensorTrend captionColor={theme.textSecondary} saved={Boolean(provenance)} readings={recentReadings} color={color} unit={unit} compact={compact || tight} inline={tight} />
        </View>
        {!!advice && <View style={styles.advice} testID="critical-sensor-tip">
          <Text style={styles.adviceLabel}>{advice.direction === 'low' ? 'Critically low' : 'Critically high'}</Text>
          <Text style={styles.adviceText}>{advice.short}</Text>
          <Text style={styles.adviceLink}>Open for steps</Text>
        </View>}
      </View>
    </PressableScale>
  );
}

const createStyles = (theme, compact, tight) =>
  StyleSheet.create({
    cardContainer: {
      flex: 1,
      width: '100%',
    },
    card: {
      flex: 1,
      borderRadius: borderRadius.lg,
      padding: tight ? 8 : compact ? 12 : 16,
      borderWidth: 1,
      borderColor: theme.border,
      overflow: 'hidden',
      position: 'relative',
      backgroundColor: theme.surface,
    },
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: spacing.xs,
      marginBottom: tight ? 2 : spacing.xs,
      zIndex: 1,
    },
    sensorLabel: {
      flexDirection: 'row',
      alignItems: 'center',
      flexShrink: 1,
      minWidth: 0,
      gap: spacing.sm,
    },
    iconBadge: {
      width: tight ? 24 : compact ? 28 : 36,
      height: tight ? 24 : compact ? 28 : 36,
      borderRadius: borderRadius.md,
      justifyContent: 'center',
      alignItems: 'center',
    },
    label: {
      ...typography.bodySmall,
      color: theme.textSecondary,
      fontSize: 14,
      lineHeight: 19,
      fontWeight: '600',
      flexShrink: 1,
    },
    body: { flexGrow: 1 },
    tightBody: { flexGrow: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    valueRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      gap: spacing.xs,
      zIndex: 1,
    },
    reading: {
      flexDirection: 'row',
      alignItems: 'baseline',
      flexWrap: 'wrap',
      columnGap: spacing.xs,
    },
    value: {
      color: theme.text,
      fontVariant: ['tabular-nums'],
      fontSize: tight ? 24 : compact ? 34 : 42,
      fontWeight: theme.isDarkMode ? '800' : '700',
      letterSpacing: -0.8,
    },
    unit: {
      fontSize: compact ? 12 : 14,
      fontWeight: '600',
      color: theme.textSecondary,
    },
    advice: { marginTop: spacing.sm, padding: spacing.sm, gap: spacing.xs,
      borderWidth: 1, borderColor: theme.dangerBorder, borderRadius: borderRadius.md, backgroundColor: theme.surfaceLight },
    adviceLabel: { ...typography.bodySmall, fontWeight: '700', color: theme.text },
    adviceText: { ...typography.bodySmall, color: theme.text },
    adviceLink: { ...typography.caption, color: theme.accent, fontWeight: '700' },
  });
