import { targetStatus } from '../utils/plantThresholds';
import { useMemo } from 'react';
import { View, Text, StyleSheet, Platform } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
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
import { getSensorStatus, getStatusColor, getStatusLabel } from '../utils/helpers';
import PressableScale from './PressableScale';
import StatusBadge from './StatusBadge';
import SensorTrend from './SensorTrend';
import { criticalSensorAdvice } from '../utils/criticalSensorAdvice';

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
  value,
  displayValue = value,
  unit,
  label,
  color = '#10B981',
  gradient,
  onPress,
  recentReadings = [],
  provenance,
  stale = false,
  switching = false,
  health,
  thresholds,
  adviceEligible = false,
  compact = false,
}) {
  const theme = useThemeColors();
  const styles = useMemo(() => createStyles(theme, compact), [theme, compact]);

  const available = typeof value === 'number' && Number.isFinite(value);
  const range = thresholds?.[sensorKey];
  const status = !available || stale || provenance ? 'unknown' : range
    ? targetStatus(value, range)
    : thresholds ? 'unknown' : getSensorStatus(sensorKey, value);
  const statusColor = getStatusColor(status, theme);
  const advice = criticalSensorAdvice(sensorKey, value ?? null, range, adviceEligible && status === 'critical');
  const IconComponent = SENSOR_ICONS[sensorKey] || Thermometer;

  const statusBadge = (
    <StatusBadge
      label={switching ? 'Switching…' : provenance || (stale ? 'Stale' : health === 'failing' || health === 'error' ? 'Disconnected'
        : health === 'waiting' ? 'Starting' : !available ? 'Offline' : thresholds && !range ? 'Measured' : getStatusLabel(status))}
      status={switching ? 'local' : status === 'normal' ? 'normal' : status === 'warning' ? 'warning' : status === 'critical' ? 'critical' : 'offline'}
      pulse={status === 'normal' && available}
      customColor={!switching && status !== 'normal' ? statusColor : undefined}
      labelColor={theme.text}
    />
  );

  return (
    <PressableScale onPress={onPress} accessibilityRole="button" accessibilityState={{ busy: switching }}
      testID={`dashboard-sensor-${sensorKey}`} style={styles.cardContainer}>
      <LinearGradient
        colors={theme.cardGradients.default}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.card}
        {...(Platform.OS === 'web' && { dataSet: { hygrowPanel: 'true' } })}
      >
        <LinearGradient
          colors={gradient || [color, `${color}40`]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={styles.accentLine}
        />

        {!compact && <View style={styles.watermarkContainer} pointerEvents="none" aria-hidden>
          <IconComponent color={color} size={64} opacity={0.06} />
        </View>}

        <View style={styles.header}>
          <View style={styles.sensorLabel}>
            <View style={[styles.iconBadge, { backgroundColor: theme.isDarkMode ? theme.surfaceLight : `${color}18` }]}>
              <IconComponent color={color} size={compact ? 14 : 17} strokeWidth={2.2} />
            </View>
            <Text style={styles.label}>{label}</Text>
          </View>
          {!compact && statusBadge}
        </View>

        <View style={styles.valueRow}>
          <View style={styles.reading}>
            <Text style={styles.value}>{available ? displayValue : '--'}</Text>
            {available && unit ? <Text style={styles.unit}>{unit}</Text> : null}
          </View>
          {compact && statusBadge}
        </View>

        <SensorTrend readings={recentReadings} color={color} unit={unit} compact={compact} />
        {!!advice && <View style={styles.advice} testID="critical-sensor-tip">
          <Text style={styles.adviceLabel}>{advice.direction === 'low' ? 'Critically low' : 'Critically high'}</Text>
          <Text style={styles.adviceText}>{advice.short}</Text>
          <Text style={styles.adviceLink}>Open for steps</Text>
        </View>}
      </LinearGradient>
    </PressableScale>
  );
}

const createStyles = (theme, compact) =>
  StyleSheet.create({
    cardContainer: {
      flex: 1,
      width: '100%',
    },
    card: {
      flex: 1,
      borderRadius: borderRadius.lg,
      minHeight: compact ? 176 : 232,
      padding: compact ? 12 : spacing.md,
      borderWidth: 1,
      borderColor: theme.border,
      overflow: 'hidden',
      position: 'relative',
      backgroundColor: theme.surface,
    },
    accentLine: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      height: 2,
    },
    watermarkContainer: {
      position: 'absolute',
      right: spacing.sm,
      bottom: spacing.sm,
      zIndex: 0,
    },
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: spacing.xs,
      marginBottom: spacing.sm,
      zIndex: 1,
    },
    sensorLabel: {
      flexDirection: 'row',
      alignItems: 'center',
      flexShrink: 1,
      minWidth: 0,
      gap: spacing.xs,
    },
    iconBadge: {
      width: compact ? 20 : 28,
      height: compact ? 20 : 28,
      borderRadius: borderRadius.md,
      justifyContent: 'center',
      alignItems: 'center',
    },
    label: {
      ...typography.bodySmall,
      color: theme.textSecondary,
      fontWeight: '500',
      flexShrink: 1,
    },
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
      fontSize: compact ? 30 : 38,
      fontWeight: '800',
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
