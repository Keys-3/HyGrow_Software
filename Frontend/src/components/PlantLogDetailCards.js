import { useMemo, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Activity, CheckCircle2, ChevronDown, ChevronUp, Cpu, Sliders } from 'lucide-react-native';

import { PressableScale } from './PressableScale';
import { borderRadius, buttonLabelAlignment, spacing, typography, useThemeColors } from '../theme/theme';

function useCardTheme() {
  const theme = useThemeColors();
  const styles = useMemo(() => createStyles(theme), [theme]);
  return { theme, styles };
}

export function AssignedDeviceCard({ deviceName, growingSystem, groups }) {
  const { theme, styles } = useCardTheme();
  const { width } = useWindowDimensions();
  const compact = width < 600;
  const [expanded, setExpanded] = useState(false);
  const Chevron = expanded ? ChevronUp : ChevronDown;

  return (
    <View style={styles.card} testID="plant-log-assigned-device">
      <View style={styles.cardHeader}>
        <View style={styles.heading}>
          <Cpu size={18} color={theme.accent} />
          <Text accessibilityRole="header" style={styles.title}>Assigned device</Text>
        </View>
        <PressableScale accessibilityRole="button" accessibilityState={{ expanded }}
          style={[styles.button, styles.optionsButton, compact && styles.compactOptionsButton]} onPress={() => setExpanded(open => !open)}>
          <Sliders size={15} color={theme.accent} />
          <Text style={styles.buttonLabel}>Crop options</Text>
          <Chevron size={15} color={theme.textSecondary} />
        </PressableScale>
      </View>

      <View style={styles.deviceDetails}>
        <View style={styles.deviceField}>
          <Text style={styles.label}>Device name</Text>
          <Text style={styles.fieldValue}>{deviceName || 'Unassigned'}</Text>
        </View>
        <View style={styles.deviceField}>
          <Text style={styles.label}>Growing system</Text>
          <Text style={styles.fieldValue}>{growingSystem || '—'}</Text>
        </View>
      </View>

      {expanded && <View style={styles.actionGroups}>
        {groups.map(({ title, actions }) => (
          <View key={title} style={[styles.actionGroup, width >= 900 && styles.actionGroupWide]}>
            <Text style={[styles.label, width >= 900 && styles.actionGroupLabel]}>{title}</Text>
            <View style={[styles.actions, compact && styles.actionsCompact]}>
              {actions.map(({ label, busyLabel, Icon, onPress, busy, disabled, danger }) => (
                <PressableScale key={label} accessibilityRole="button"
                  style={[styles.button, danger && styles.dangerButton, (busy || disabled) && styles.disabled]}
                  disabled={busy || disabled} onPress={onPress}>
                  {busy ? <ActivityIndicator size="small" color={theme.accent} />
                    : <Icon size={15} color={danger ? theme.danger : theme.primary} />}
                  <Text style={[styles.buttonLabel, danger && styles.dangerLabel]}>{busy ? busyLabel : label}</Text>
                </PressableScale>
            ))}
          </View>
        </View>
        ))}
      </View>}
    </View>
  );
}

export function DailySensorLoggerCard({ sampleCount, syncing, synced, connectionMessage, error, averages, onSave }) {
  const { theme, styles } = useCardTheme();
  const { width } = useWindowDimensions();
  const compact = width < 600;
  const syncLabel = syncing ? 'Syncing…' : synced ? 'Synced' : 'Auto-sync ready';
  const buttonText = theme.adapt('#111914', '#FFFFFF');

  return (
    <View style={styles.card} testID="plant-log-daily-logger">
      <View style={[styles.cardHeader, compact && styles.stackedHeader]}>
        <View style={styles.heading}>
          <Activity size={18} color={theme.accent} />
          <Text accessibilityRole="header" style={styles.title}>Today’s sensor averages</Text>
        </View>
        <View style={styles.statusRow}>
          <Text style={styles.badge}>{sampleCount} {sampleCount === 1 ? 'reading' : 'readings'}</Text>
          <Text style={[styles.badge, synced && styles.syncedBadge]}>{syncLabel}</Text>
        </View>
      </View>

      <Text style={styles.connection}>{connectionMessage}</Text>
      {error ? <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text> : null}

      {!!averages.length && <View style={styles.metrics} testID="plant-log-daily-metrics">
        {averages.map(({ key, label, value, range }) => (
          <View key={key} style={styles.metric}>
            <Text style={styles.label}>{label}</Text>
            <Text style={styles.metricValue}>{value}</Text>
            <Text style={styles.connection}>{range}</Text>
          </View>
        ))}
      </View>}

      <PressableScale accessibilityRole="button" onPress={onSave} disabled={syncing}
        style={[styles.button, styles.saveButton, compact && styles.saveButtonCompact, syncing && styles.disabled]}>
        {syncing ? <ActivityIndicator size="small" color={buttonText} /> : <CheckCircle2 size={16} color={buttonText} />}
        <Text style={[styles.buttonLabel, { color: buttonText }]}>{syncing ? 'Saving…' : 'Save today’s average'}</Text>
      </PressableScale>
    </View>
  );
}

function createStyles(theme) {
  return StyleSheet.create({
    card: {
      backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border,
      borderRadius: borderRadius.xxl, padding: spacing.md, gap: spacing.md,
    },
    cardHeader: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      columnGap: spacing.sm, rowGap: spacing.sm,
    },
    stackedHeader: { flexDirection: 'column', alignItems: 'flex-start' },
    heading: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1 },
    title: { ...typography.h4, color: theme.text, flexShrink: 1 },
    deviceDetails: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.lg, rowGap: spacing.md },
    deviceField: { minWidth: 130, maxWidth: 260, flex: 1, gap: spacing.xs },
    label: { ...typography.bodySmall, color: theme.textSecondary, fontWeight: '600' },
    fieldValue: { ...typography.body, color: theme.text, fontWeight: '700' },
    actionGroups: { borderTopWidth: 1, borderTopColor: theme.border, paddingTop: spacing.md, gap: spacing.md },
    actionGroup: { gap: spacing.sm },
    actionGroupWide: { flexDirection: 'row', alignItems: 'center' },
    actionGroupLabel: { width: 112 },
    actions: { flex: 1, flexDirection: 'row', gap: spacing.sm },
    actionsCompact: { flexDirection: 'column' },
    button: {
      minHeight: 44, maxWidth: '100%', flexShrink: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
      gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
      borderWidth: 1, borderColor: theme.borderStrong, borderRadius: borderRadius.md,
      backgroundColor: theme.surfaceLight,
    },
    buttonLabel: { ...typography.bodySmall, ...buttonLabelAlignment, color: theme.text, fontWeight: '700', flexShrink: 1 },
    optionsButton: { flexShrink: 0 },
    compactOptionsButton: { paddingHorizontal: spacing.sm, gap: spacing.xs },
    disabled: { opacity: 0.6 },
    dangerButton: { backgroundColor: theme.surface, borderColor: theme.dangerBorder },
    dangerLabel: { color: theme.dangerDark },
    statusRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    badge: {
      ...typography.caption, color: theme.textSecondary, fontWeight: '600', paddingVertical: spacing.xs,
      paddingHorizontal: spacing.sm, borderRadius: borderRadius.sm, backgroundColor: theme.surfaceLight,
    },
    syncedBadge: { color: theme.successDark, backgroundColor: theme.successLight },
    connection: { ...typography.bodySmall, color: theme.textSecondary },
    error: { ...typography.bodySmall, color: theme.dangerDark },
    metrics: {
      gap: spacing.sm,
      ...Platform.select({
        web: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 128px), 1fr))' },
        default: { flexDirection: 'row', flexWrap: 'wrap' },
      }),
    },
    metric: {
      borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.sm,
      backgroundColor: theme.surfaceLight, padding: spacing.sm, gap: spacing.xs,
      ...Platform.select({ default: { flexBasis: 128, flexGrow: 1 }, web: { minWidth: 0 } }),
    },
    metricValue: { ...typography.h4, color: theme.text, fontVariant: ['tabular-nums'] },
    saveButton: { alignSelf: 'center', backgroundColor: theme.primary, borderColor: theme.primary },
    saveButtonCompact: { alignSelf: 'stretch', justifyContent: 'center', borderRadius: borderRadius.sm },
  });
}
