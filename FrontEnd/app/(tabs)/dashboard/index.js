import { useMemo, useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Activity, ArrowRight, ChevronDown, CircleCheck, Settings2 } from 'lucide-react-native';
import { BrandIcon } from '../../../src/components/BrandIcon';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useShallow } from 'zustand/react/shallow';

import { DashboardAlerts } from '../../../src/components/DashboardAlerts';
import { TelemetrySourceIcon } from '../../../src/components/TelemetrySourceIcon';
import DashboardZoneIllustration from '../../../src/components/DashboardZoneIllustration';
import IotConnectionModal from '../../../src/components/IotConnectionModal';
import { PressableScale } from '../../../src/components/PressableScale';
import SensorCard from '../../../src/components/SensorCard';
import SkeletonLoader from '../../../src/components/SkeletonLoader';
import StatusBadge from '../../../src/components/StatusBadge';
import { useNavigationTransition } from '../../../src/components/transitions/ScreenTransitionProvider';
import { useMultiSensorSets } from '../../../src/hooks/useMultiSensorSets';
import useAppStore from '../../../src/store/useAppStore';
import { borderRadius, spacing, typography, useThemeColors } from '../../../src/theme/theme';
import { SENSOR_CONFIG } from '../../../src/utils/constants';
import { resolveSensorDeviceId } from '../../../src/utils/deviceAssignment';
import { formatSensorValue } from '../../../src/utils/helpers';
import { targetStatus } from '../../../src/utils/plantThresholds';
import { SENSOR_CHANNELS } from '../../../src/utils/sensorPreferences';
import { alertEligible } from '../../../src/utils/telemetry';

const MAX_CONTENT_WIDTH = 1460;

export default function DashboardScreen() {
  const router = useRouter();
  const navigateWithTransition = useNavigationTransition();
  const theme = useThemeColors();
  const { width: windowWidth, height: windowHeight, fontScale } = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();
  const desktop = windowWidth >= 768;
  const inset = desktop ? spacing.lg : spacing.md;
  const [contentWidth, setContentWidth] = useState(null);
  const [showConnection, setShowConnection] = useState(false);
  const [showZones, setShowZones] = useState(false);
  const {
    sensorSets, usingManagedDevices, activeSensorSetId, activeSet, targetContext, activeTelemetry: current,
    deviceId, trustedHardwareId, localError, activeSetAlerts, history, visibleSensorKeys,
    loading, error, isOffline, stale, isLastKnown, setActiveSensorSetId,
  } = useMultiSensorSets();
  const canConfigureConnection = Platform.OS !== 'web' && !usingManagedDevices;

  const assignedSetIds = useAppStore(useShallow(state => sensorSets
    .filter(set => usingManagedDevices ? set.deviceId : resolveSensorDeviceId(state, state.user?.id, set.id))
    .map(set => set.id)));
  const live = Boolean(current && !isOffline && !stale && !isLastKnown);
  const firstLoad = loading && !current;
  const activeSource = live ? current.source : null;
  const availableWidth = contentWidth ?? Math.min(MAX_CONTENT_WIDTH, windowWidth - (desktop ? 82 : 0)) - inset * 2;
  const cardGap = desktop ? spacing.md : spacing.sm;
  const compactCards = !desktop || windowHeight < 650;
  const minCardWidth = (desktop ? 172 : 140) * Math.max(1, fontScale);
  const columns = Math.max(1, Math.min(desktop ? 4 : 2, Math.floor((availableWidth + cardGap) / (minCardWidth + cardGap))));
  const cardWidth = Math.max(0, Math.floor((availableWidth - cardGap * (columns - 1)) / columns));
  const wideOverview = availableWidth >= 720;
  const styles = useMemo(() => createStyles(theme, desktop, inset, cardGap, bottom), [theme, desktop, inset, cardGap, bottom]);
  const showIllustration = availableWidth >= (desktop ? 520 : 305) * Math.max(1, fontScale);
  const adjust = () => navigateWithTransition('/settings', 'Settings', 'tab');
  const sourceStatus = activeSource ?? (isLastKnown ? 'saved' : loading ? 'loading' : 'offline');
  const status = live ? 'Live readings' : isLastKnown ? 'Saved readings' : firstLoad ? 'Loading readings' : 'Device offline';
  const updated = current?.receivedAt ? new Date(current.receivedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : null;

  const sensors = useMemo(() => {
    const recent = history.slice(-12);
    return visibleSensorKeys.filter(key => SENSOR_CONFIG[key]).map(key => {
      const config = SENSOR_CONFIG[key];
      const value = current?.[key] ?? null;
      return {
        key, config, value,
        points: recent.map(point => ({
          timeMs: point.sampledUptimeMs,
          value: alertEligible(point, key, point.observedAt) ? point[key] : null,
        })),
      };
    });
  }, [history, visibleSensorKeys, current]);

  const targets = live ? sensors.filter(({ key }) => activeSet.thresholds[key] && alertEligible(current, key)) : [];
  const inRange = targets.filter(({ key, value }) => targetStatus(value, activeSet.thresholds[key]) === 'normal').length;
  const targetSummary = targets.length ? inRange + ' of ' + targets.length + ' in range' : sensors.length ? 'Waiting for live readings' : 'Sensors hidden';

  return (
    <View style={styles.container}>
      <View style={styles.toolbar} testID="dashboard-toolbar">
        <View style={styles.toolbarContext}>
          {desktop && <View style={styles.brand}><BrandIcon size={23} /><Text style={styles.brandName}>HyGrow</Text></View>}
          <StatusBadge label={status} status={live ? 'online' : 'offline'} />
          {desktop && updated && <Text style={styles.secondary}>Updated {updated}</Text>}
        </View>
        <View style={styles.toolbarActions}>
          {desktop && <TelemetrySourceIcon source={sourceStatus} />}
          {desktop && <DashboardAlerts alerts={activeSetAlerts} zone={sensorSets.length ? activeSet.name : undefined} onAdjust={adjust} />}
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        testID="dashboard-scroll"
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.sections} onLayout={event => setContentWidth(event.nativeEvent.layout.width)} testID="dashboard-content">
          <View style={styles.heading}>
            <Text accessibilityRole="header" style={styles.title}>Dashboard</Text>
            {desktop && !compactCards && <Text style={styles.subtitle}>View the latest readings from your growing operation.</Text>}
          </View>

          <View style={[styles.overview, wideOverview && styles.horizontalOverview]}>
            <View style={[styles.zoneCard, wideOverview && styles.zoneWide]} testID="dashboard-zone">
              <View style={styles.zoneBody}>
                <View style={styles.zoneCopy}>
                  <Text style={styles.secondary}>Selected device</Text>
                  <Text accessibilityRole="header" style={styles.zoneName}>{sensorSets.length ? activeSet.name : 'No device'}</Text>
                  {sensorSets.length > 0 && <Text style={styles.zoneDetail}>{activeSet.crop}{!usingManagedDevices ? ' · ' + (targetContext.period === 'day' ? 'Day' : 'Night') + ' targets' : ''}</Text>}
                </View>
                {showIllustration && <DashboardZoneIllustration theme={theme} width={desktop ? 156 : 96} zoneId={activeSensorSetId} />}
              </View>
              <View style={styles.zoneFooter}>
                <View style={styles.targetSummary}>
                  <CircleCheck size={16} color={theme.primary} />
                  <Text style={styles.summaryText}>{targetSummary}</Text>
                </View>
                <PressableScale
                  accessibilityRole="button"
                  accessibilityState={{ expanded: showZones }}
                  onPress={() => sensorSets.length ? setShowZones(open => !open) : adjust()}
                  style={styles.zoneSwitch}
                >
                    <Text style={styles.zoneSwitchText}>{sensorSets.length ? 'Switch device' : 'Manage devices'}</Text>
                  {sensorSets.length > 0 && <ChevronDown size={16} color={theme.primary} />}
                </PressableScale>
              </View>
              {showZones && <View style={styles.zoneList}>
                {sensorSets.map(set => {
                  const selected = set.id === activeSensorSetId;
                  return <PressableScale
                    key={set.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => { setActiveSensorSetId(set.id); setShowZones(false); }}
                    style={[styles.zoneOption, selected && styles.zoneOptionSelected]}
                  >
                    <View style={styles.zoneCopy}>
                      <Text style={styles.buttonText}>{set.name}</Text>
                        <Text style={styles.secondary}>{usingManagedDevices ? set.crop : set.zone}{assignedSetIds.includes(set.id) ? '' : ' · Unassigned'}</Text>
                    </View>
                    {selected && <CircleCheck size={18} color={theme.primary} />}
                  </PressableScale>;
                })}
              </View>}
            </View>

            <View style={[styles.quickActions, wideOverview && styles.wideActions, wideOverview && (showZones || !canConfigureConnection) && styles.actionsAtTop]}>
              <PressableScale accessibilityRole="button" onPress={() => navigateWithTransition('/plants?view=trends', 'Plant logs', 'tab')} style={styles.actionCard} testID="dashboard-trends">
                <Activity size={21} color={theme.primary} />
                <Text style={styles.actionLabel}>Sensor trends</Text>
                <ArrowRight size={17} color={theme.textSecondary} />
              </PressableScale>
              {canConfigureConnection && <PressableScale accessibilityRole="button" onPress={() => setShowConnection(true)} style={styles.actionCard} testID="dashboard-connection">
                <Settings2 size={21} color={theme.primary} />
                <Text style={styles.actionLabel}>Device connection</Text>
                <ArrowRight size={17} color={theme.textSecondary} />
              </PressableScale>}
            </View>
          </View>

          {error && !firstLoad ? <View style={styles.notice}>
            <Text style={styles.noticeTitle}>{deviceId ? 'Device readings unavailable' : 'No device assigned'}</Text>
            <Text style={styles.secondary}>{error}</Text>
            {typeof error === 'string' && error.includes('Settings') && <PressableScale accessibilityRole="button" onPress={adjust} style={styles.noticeAction}>
              <Text style={styles.zoneSwitchText}>Open Settings</Text>
            </PressableScale>}
          </View> : null}
          {sensors.length > 0 && isLastKnown && !error ? <View style={styles.notice}>
            <Text style={styles.noticeTitle}>Showing last saved readings</Text>
            <Text style={styles.secondary}>Fresh readings will appear when the device reconnects.</Text>
          </View> : null}

          <View style={styles.readings}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>Sensor readings</Text>
            {!sensors.length ? <View style={styles.notice}>
              <Text style={styles.noticeTitle}>No enabled sensor channels</Text>
              <Text style={styles.secondary}>Check sensor visibility and device settings.</Text>
            </View> : null}
            {sensors.length > 0 && !current && !firstLoad && !error ? <View style={styles.notice}>
              <Text style={styles.noticeTitle}>No sensor readings yet</Text>
              <Text style={styles.secondary}>Connect a device to see readings here.</Text>
            </View> : null}
            {firstLoad && sensors.length > 0 ? <View style={styles.grid} accessibilityState={{ busy: true }}>
              {sensors.map(({ key }) => <View key={key} style={[styles.gridItem, { flexBasis: cardWidth }]}>
                <SkeletonLoader height={compactCards ? 94 : 148} radius={borderRadius.lg} />
              </View>)}
            </View> : null}
            {current && sensors.length > 0 && <View style={styles.grid} testID="dashboard-sensor-grid">
              {sensors.map(({ key, config, value, points }) => <View key={key} style={[styles.gridItem, { flexBasis: cardWidth }]}>
                <SensorCard
                  compact={compactCards}
                  thresholds={activeSet.thresholds}
                  stale={!live}
                  sensorKey={key}
                  value={value}
                  displayValue={formatSensorValue(key, value)}
                  unit={config.unit}
                  label={SENSOR_CHANNELS[key] ?? config.label}
                  color={config.color}
                  gradient={theme.gradients[key] || [config.color, config.color]}
                  recentReadings={points}
                  onPress={() => router.push({ pathname: '/dashboard/[sensorId]', params: { sensorId: key } })}
                />
              </View>)}
            </View>}
          </View>
        </View>
      </ScrollView>

      {canConfigureConnection && <IotConnectionModal visible={showConnection} activeSource={activeSource} onClose={() => setShowConnection(false)}
        deviceId={deviceId} trustedHardwareId={trustedHardwareId} localError={localError} />}
    </View>
  );
}

function createStyles(theme, desktop, inset, cardGap, safeBottom) {
  const surface = { backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.borderStrong, borderRadius: borderRadius.xl };
  const serif = Platform.select({ web: 'Fraunces, Georgia, serif', ios: 'Georgia', android: 'serif' });
  return StyleSheet.create({
    container: { flex: 1, minWidth: 0 },
    toolbar: { alignSelf: 'center', width: '100%', maxWidth: MAX_CONTENT_WIDTH, paddingHorizontal: inset, paddingVertical: spacing.sm, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, zIndex: 2 },
    toolbarContext: { flexShrink: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: desktop ? spacing.md : spacing.sm },
    toolbarActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    brand: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingRight: spacing.md, borderRightWidth: 1, borderRightColor: theme.borderStrong },
    brandName: { color: theme.text, fontSize: 21, fontWeight: '800' },
    scroll: { flex: 1, minWidth: 0 },
    content: { width: '100%', alignSelf: 'center', maxWidth: MAX_CONTENT_WIDTH, paddingHorizontal: inset, paddingTop: desktop ? spacing.sm : 0, paddingBottom: Math.max(desktop ? spacing.sm : spacing.md, safeBottom) },
    sections: { gap: desktop ? spacing.md : 12 },
    heading: { gap: spacing.xs },
    title: { color: theme.text, fontFamily: serif, fontSize: desktop ? 48 : 36, lineHeight: desktop ? 54 : 42, fontWeight: '700', letterSpacing: desktop ? -1.5 : -0.8 },
    subtitle: { ...typography.body, color: theme.textSecondary },
    overview: { gap: desktop ? spacing.md : spacing.sm },
    horizontalOverview: { flexDirection: 'row', alignItems: 'stretch' },
    zoneCard: { ...surface, paddingHorizontal: desktop ? spacing.lg : 12, paddingTop: desktop ? 12 : spacing.sm, paddingBottom: spacing.xs, gap: spacing.xs, minWidth: 0 },
    zoneWide: { flex: 2 },
    zoneBody: { flexDirection: 'row', gap: spacing.md, alignItems: 'center' },
    zoneCopy: { flex: 1, minWidth: 0, gap: 4 },
    secondary: { ...typography.bodySmall, color: theme.textSecondary },
    zoneName: { fontFamily: serif, color: theme.text, fontWeight: '700', fontSize: desktop ? 32 : 26, lineHeight: desktop ? 39 : 33, letterSpacing: -0.4 },
    zoneDetail: { ...typography.body, color: theme.textSecondary },
    zoneFooter: { borderTopWidth: 1, borderTopColor: theme.border, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.xs },
    targetSummary: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1, minHeight: 36 },
    summaryText: { color: theme.text, fontWeight: '700', fontSize: 15 },
    zoneSwitch: { minHeight: 44, justifyContent: 'center', flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    zoneSwitchText: { color: theme.primary, fontSize: 14, fontWeight: '700' },
    zoneList: { gap: spacing.xs },
    zoneOption: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.sm, paddingVertical: 9, borderRadius: borderRadius.md, minHeight: 48 },
    zoneOptionSelected: { backgroundColor: theme.surfaceLight },
    buttonText: { fontSize: 14, color: theme.text, fontWeight: '700' },
    quickActions: { flexDirection: 'row', gap: spacing.sm },
    wideActions: { flex: 1, gap: spacing.md, flexDirection: 'column' },
    actionsAtTop: { alignSelf: 'flex-start' },
    actionCard: { ...surface, minHeight: desktop ? 58 : 48, flexBasis: 0, flexGrow: 1, flexDirection: 'row', alignItems: 'center', gap: desktop ? spacing.md : spacing.sm, paddingHorizontal: desktop ? spacing.lg : 12, paddingVertical: spacing.xs },
    actionLabel: { flex: 1, color: theme.text, fontSize: desktop ? 17 : 14, fontWeight: '700', lineHeight: desktop ? 22 : 18 },
    notice: { ...surface, padding: spacing.md, gap: spacing.sm },
    noticeTitle: { ...typography.h4, color: theme.text },
    noticeAction: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
    readings: { gap: spacing.sm },
    sectionTitle: { ...typography.h2, color: theme.text },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: cardGap },
    gridItem: { flexGrow: 1, flexShrink: 1, minWidth: 0 },
  });
}
