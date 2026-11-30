import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { ArrowRight, Bell, Thermometer, TriangleAlert, Waves, X, Zap } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useIsFocused } from 'expo-router';
import { borderRadius, shadows, spacing, useThemeColors } from '../theme/theme';
import { formatSensorValue } from '../utils/helpers';
import { SENSOR_CHANNELS } from '../utils/sensorPreferences';
import type { SensorKey } from '../utils/constants';
import type { SetAlert } from '../utils/sensorSets';
import { PressableScale } from './PressableScale';
import StatusBadge from './StatusBadge';

const icons = { temperature: Thermometer, tds: Zap, waterLevel: Waves };

export function DashboardAlerts({ alerts, deviceName, onAdjust, compact = false }: {
  alerts: SetAlert[];
  deviceName?: string;
  onAdjust: () => void;
  compact?: boolean;
}) {
  const theme = useThemeColors();
  const styles = createStyles(theme);
  const anchor = useRef<ComponentRef<typeof View>>(null);
  const closeButton = useRef<ComponentRef<typeof Pressable>>(null);
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [position, setPosition] = useState<{ top: number; right: number } | null>(null);
  const [visible, setVisible] = useState(false);
  const focused = useIsFocused();
  useEffect(() => { if (!focused) setVisible(false); }, [focused]);
  const count = alerts.length;
  const hasCritical = alerts.some(alert => alert.type === 'critical');
  const ordered = [...alerts].sort((first, second) => Number(second.type === 'critical') - Number(first.type === 'critical'));
  const panelWidth = Math.min(390, width - 2 * spacing.md);
  const top = position?.top ?? insets.top + 60;

  const open = () => {
    if (compact || !anchor.current) {
      setVisible(true);
      return;
    }
    anchor.current.measureInWindow((x, y, triggerWidth, triggerHeight) => {
      setPosition({ top: y + triggerHeight + spacing.sm, right: Math.max(spacing.md, width - x - triggerWidth) });
      setVisible(true);
    });
  };

  return (
    <View ref={anchor} collapsable={false}>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={count ? `Alerts, ${count} active` : 'Alerts'}
        accessibilityState={{ expanded: visible }}
        onPress={open}
        style={styles.trigger}
      >
        <Bell size={20} color={theme.text} />
        {count > 0 && <View style={[styles.count, { backgroundColor: hasCritical ? theme.dangerDark : theme.warningDark }]}>
          <Text style={styles.countText}>{count}</Text>
        </View>}
      </PressableScale>
      <Modal
        visible={visible && focused}
        transparent
        statusBarTranslucent
        navigationBarTranslucent
        animationType={compact ? 'fade' : 'none'}
        onShow={() => closeButton.current?.focus?.()}
        onRequestClose={() => setVisible(false)}
      >
        <View style={styles.overlay}>
          <Pressable
            style={[StyleSheet.absoluteFill, compact && styles.scrim]}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            accessible={false}
            tabIndex={-1}
            onPress={() => setVisible(false)}
          />
          <View
            accessibilityViewIsModal
            testID="dashboard-alerts-panel"
            style={[styles.panel, compact ? [styles.sheet, { paddingBottom: Math.max(spacing.md, insets.bottom) }] : {
              position: 'absolute', width: panelWidth, top, right: position?.right ?? spacing.md,
              maxHeight: Math.max(170, height - top - insets.bottom - spacing.md),
            }]}
          >
            <View style={styles.header}>
              <View style={styles.headerCopy}>
                <Text accessibilityRole="header" style={styles.title}>Active alerts</Text>
                {deviceName ? <Text style={styles.detail}>{deviceName}</Text> : null}
              </View>
              <Pressable
                ref={closeButton}
                accessibilityRole="button"
                accessibilityLabel="Close alerts"
                onPress={() => setVisible(false)}
                style={styles.close}
              >
                <X size={18} color={theme.textSecondary} />
              </Pressable>
            </View>
            {count > 0 ? <ScrollView style={styles.list} showsVerticalScrollIndicator>
              {ordered.map(alert => {
                const key = alert.sensorKey as keyof typeof SENSOR_CHANNELS;
                const Icon = icons[key as keyof typeof icons] ?? TriangleAlert;
                const isHigh = alert.value > alert.threshold;
                const critical = alert.type === 'critical';
                const color = critical ? theme.danger : theme.warning;
                const unit = alert.unit ? ` ${alert.unit}` : '';
                const reading = formatSensorValue(key as SensorKey, alert.value);
                const threshold = formatSensorValue(key as SensorKey, alert.threshold);
                return <View key={alert.id} style={styles.row}>
                  <View style={[styles.icon, { backgroundColor: critical ? theme.dangerLight : theme.warningLight }]}>
                    <Icon size={18} color={color} />
                  </View>
                  <View style={styles.rowCopy}>
                    <Text style={styles.rowTitle}>{SENSOR_CHANNELS[key] ?? alert.sensorLabel} {isHigh ? 'above' : 'below'} target</Text>
                    <Text style={styles.detail}>{reading}{unit} · {isHigh ? 'Maximum' : 'Minimum'} {threshold}{unit}</Text>
                  </View>
                  <StatusBadge label={critical ? 'Critical' : 'Warning'} status={alert.type} labelColor={theme.text} />
                </View>;
              })}
            </ScrollView> : <Text style={styles.empty}>No active sensor alerts.</Text>}
            {count > 0 && <PressableScale accessibilityRole="button" onPress={() => { setVisible(false); onAdjust(); }} style={styles.footer}>
              <Text style={styles.footerText}>Adjust thresholds</Text>
              <ArrowRight size={16} color={theme.primary} />
            </PressableScale>}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const createStyles = (theme: ReturnType<typeof useThemeColors>) => StyleSheet.create({
  trigger: { width: 44, height: 44, borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.md, backgroundColor: theme.surface, alignItems: 'center', justifyContent: 'center' },
  count: { position: 'absolute', top: -4, right: -4, borderRadius: borderRadius.full, minWidth: 19, height: 19, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' },
  countText: { color: '#fff', fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
  overlay: { flex: 1, justifyContent: 'flex-end' },
  scrim: { backgroundColor: 'rgba(0, 0, 0, 0.44)' },
  panel: { backgroundColor: theme.surface, borderColor: theme.borderStrong, borderWidth: 1, borderRadius: borderRadius.xl, paddingHorizontal: spacing.md, ...shadows.card },
  sheet: { maxHeight: '78%', borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
  header: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.sm, paddingTop: spacing.md, paddingBottom: spacing.sm },
  headerCopy: { flex: 1, minWidth: 0, gap: 4 },
  title: { fontSize: 22, fontWeight: '800', color: theme.text },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: borderRadius.md },
  list: { flexGrow: 0, flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, borderTopWidth: 1, borderTopColor: theme.border },
  icon: { width: 34, height: 34, borderRadius: borderRadius.full, alignItems: 'center', justifyContent: 'center' },
  rowCopy: { flex: 1, minWidth: 0, gap: 3 },
  rowTitle: { color: theme.text, fontSize: 14, lineHeight: 19, fontWeight: '700' },
  detail: { color: theme.textSecondary, fontSize: 13, lineHeight: 18 },
  empty: { color: theme.textSecondary, marginTop: spacing.sm, marginBottom: spacing.lg },
  footer: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', minHeight: 48, borderTopWidth: 1, borderTopColor: theme.border, gap: spacing.sm },
  footerText: { color: theme.primary, fontWeight: '700', fontSize: 14 },
});
