import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Activity, ArrowRight, ChevronDown, CircleCheck, ClipboardList, CloudOff, Settings2, WifiOff, X } from 'lucide-react-native';
import { BrandIcon } from '../../../src/components/BrandIcon';
import { useIsFocused, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useShallow } from 'zustand/react/shallow';

import { DashboardAlerts } from '../../../src/components/DashboardAlerts';
import { TelemetrySourceIcon } from '../../../src/components/TelemetrySourceIcon';
import DashboardDeviceIllustration from '../../../src/components/DashboardDeviceIllustration';
import { PressableScale } from '../../../src/components/PressableScale';
import SensorCard from '../../../src/components/SensorCard';
import SkeletonLoader from '../../../src/components/SkeletonLoader';
import { playSelectionHaptic } from '../../../src/utils/touchFeedback';
import StatusBadge from '../../../src/components/StatusBadge';
import { useNavigationTransition, useOpenDeviceScreen } from '../../../src/components/transitions/ScreenTransitionProvider';
import { useMultiSensorSets } from '../../../src/hooks/useMultiSensorSets';
import useAppStore from '../../../src/store/useAppStore';
import { borderRadius, buttonLabelAlignment, spacing, typography, useThemeColors } from '../../../src/theme/theme';
import { SENSOR_CONFIG } from '../../../src/utils/constants';
import { resolveSensorDeviceId } from '../../../src/utils/deviceAssignment';
import { formatSensorValue } from '../../../src/utils/helpers';
import { targetStatus } from '../../../src/utils/plantThresholds';
import { SENSOR_CHANNELS } from '../../../src/utils/sensorPreferences';
import { alertEligible, formatSampleAge, SENSOR_HEALTH_KEYS, shouldBreakTelemetryTrend } from '../../../src/utils/telemetry';

const MAX_CONTENT_WIDTH = 1460;
const TREND_SAMPLE_LIMIT = 50;
const sampleTimeFormat = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });

function ReadingTimestamp({ timestamp, style }) {
  const sampledAt = timestamp ? Date.parse(timestamp) : NaN;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!Number.isFinite(sampledAt)) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(timer);
  }, [sampledAt]);
  if (!Number.isFinite(sampledAt)) return null;
  return <Text style={style} testID="dashboard-reading-time">Updated {sampleTimeFormat.format(sampledAt)} · {formatSampleAge(sampledAt, now)}</Text>;
}

export default function DashboardScreen() {
  const router = useRouter();
  const focused = useIsFocused();
  const navigateWithTransition = useNavigationTransition();
  const openDeviceScreen = useOpenDeviceScreen();
  const theme = useThemeColors();
  const { width: windowWidth, height: windowHeight, fontScale } = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();
  const desktop = windowWidth >= 768;
  const inset = desktop ? spacing.lg : spacing.md;
  const [contentWidth, setContentWidth] = useState(null);
  const [showDeviceChooser, setShowDeviceChooser] = useState(false);
  const closeChooser = useRef(null);
  useEffect(() => { if (!focused) setShowDeviceChooser(false); }, [focused]);
  const {
    sensorSets, usingManagedDevices, activeSensorSetId, activeSet, targetContext, activeTelemetry: current,
    localError, cloudError, activeSetAlerts, history, visibleSensorKeys,
    loading, switchingTo, isOffline, stale, isLastKnown, setActiveSensorSetId,
  } = useMultiSensorSets();

  const assignedSetIds = useAppStore(useShallow(state => sensorSets
    .filter(set => usingManagedDevices ? set.deviceId : resolveSensorDeviceId(state, state.user?.id, set.id))
    .map(set => set.id)));
  const live = Boolean(current && !isOffline && !stale && !isLastKnown);
  const firstLoad = loading && !current && !switchingTo;
  const activeSource = live ? current.source : null;
  const availableWidth = contentWidth ?? Math.min(MAX_CONTENT_WIDTH, windowWidth - (desktop ? 82 : 0)) - inset * 2;
  const cardGap = desktop ? spacing.md : spacing.sm;
  const compactCards = !desktop || windowHeight < 650;
  const minCardWidth = (desktop ? 172 : 140) * Math.max(1, fontScale);
  const columns = Math.max(1, Math.min(desktop ? 4 : 2, Math.floor((availableWidth + cardGap) / (minCardWidth + cardGap))));
  const cardWidth = Math.max(0, Math.floor((availableWidth - cardGap * (columns - 1)) / columns));
  const wideOverview = availableWidth >= 720;
  const styles = useMemo(() => createStyles(theme, desktop, inset, cardGap, bottom), [theme, desktop, inset, cardGap, bottom]);
  const deviceWidth = wideOverview ? (availableWidth - cardGap) * 2 / 3 : availableWidth;
  const showIllustration = Boolean(activeSet && deviceWidth >= 570 * Math.max(1, fontScale));
  const showCompactIllustration = Boolean(activeSet && !showIllustration && deviceWidth >= 320 * Math.max(1, fontScale));
  const manageDevices = () => openDeviceScreen('/manage-devices');
  const adjust = () => {
    if (usingManagedDevices && activeSet?.deviceId) {
      openDeviceScreen('/device-thresholds', activeSet.deviceId, 'dashboard');
    } else {
      manageDevices();
    }
  };
  const sourceStatus = activeSource ?? (isLastKnown ? 'saved' : loading ? 'loading' : 'offline');
  const offline = Boolean(activeSet && !live && !firstLoad && !switchingTo);
  const localPermissionDenied = Boolean(localError?.includes('Allow Local Network'));
  const localStatus = localError
    ? localPermissionDenied ? 'iOS blocked local access'
      : localError.includes('Bonjour discovery') ? 'Local discovery unavailable' : 'Device not found on local Wi-Fi'
    : null;
  const status = activeSet
    ? switchingTo ? 'Switching…' : live ? (activeSource === 'local' ? 'Direct connected' : 'Cloud connected')
      : isLastKnown ? 'Saved readings' : firstLoad ? 'Loading readings' : 'Device offline'
    : loading ? 'Loading devices' : 'No device paired';

  const sensors = useMemo(() => {
    const stream = history.slice(-TREND_SAMPLE_LIMIT);
    const recent = stream.map((point, index) => ({
      point,
      breakBefore: index > 0 && shouldBreakTelemetryTrend(stream[index - 1], point),
    }));
    return visibleSensorKeys.filter(key => SENSOR_CONFIG[key]).map(key => {
      const config = SENSOR_CONFIG[key];
      const value = current?.[key] ?? null;
      return {
        key, config, value,
        points: recent.map(({ point, breakBefore }) => ({
          timeMs: point.sampledUptimeMs,
          breakBefore,
          value: alertEligible(point, key, point.observedAt) ? point[key] : null,
        })),
      };
    });
  }, [history, visibleSensorKeys, current]);

  const thresholds = activeSet?.thresholds;
  const targets = live ? sensors.filter(({ key }) => thresholds?.[key] && alertEligible(current, key)) : [];
  const inRange = targets.filter(({ key, value }) => targetStatus(value, thresholds?.[key]) === 'normal').length;
  const targetSummary = targets.length ? `${inRange} of ${targets.length} in range` : null;
  const canAdjust = Boolean(usingManagedDevices && activeSet?.deviceId);
  const deviceControl = <PressableScale accessibilityRole="button"
    accessibilityState={sensorSets.length ? { expanded: showDeviceChooser } : undefined}
    onPress={() => sensorSets.length ? setShowDeviceChooser(true) : manageDevices()}
    style={styles.deviceSwitch} testID="dashboard-device-control">
    <Text style={styles.deviceSwitchText}>{sensorSets.length ? 'Switch device' : 'Manage devices'}</Text>
    {sensorSets.length > 0 && <ChevronDown size={16} color={theme.primary} />}
  </PressableScale>;

  return (
    <View style={styles.container}>
      <View style={styles.toolbar} testID="dashboard-toolbar">
        <View style={styles.toolbarContext}>
          {desktop && <View style={styles.brand}><BrandIcon size={23} /><Text style={styles.brandName}>HyGrow</Text></View>}
          <StatusBadge label={status} status={switchingTo ? 'local' : live ? 'online' : 'offline'} />
          {!switchingTo && <ReadingTimestamp timestamp={current?.lastSensorTimestamp} style={styles.toolbarTime} />}
        </View>
        <View style={styles.toolbarActions}>
          {activeSet && desktop &&
            <TelemetrySourceIcon source={sourceStatus} managedDevice={usingManagedDevices} localError={localError}
              switchingTo={switchingTo} offline={offline} />}
          {desktop && <DashboardAlerts alerts={activeSetAlerts} deviceName={activeSet?.name} onAdjust={adjust} />}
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
            <View style={[styles.deviceCard, wideOverview && styles.deviceWide]} testID="dashboard-device">
              <View style={styles.deviceBody}>
                <View style={styles.deviceCopy}>
                  <View style={styles.deviceLabelRow}>
                    <Text style={[styles.secondary, styles.deviceLabel]}>Selected device</Text>
                    {!showIllustration && deviceControl}
                  </View>
                  <View style={styles.deviceIdentity}>
                    <View style={styles.deviceCopy}>
                      <Text accessibilityRole="header" style={styles.deviceName}>{activeSet?.name ?? (loading ? 'Loading devices' : 'No device')}</Text>
                      {activeSet && <Text style={styles.deviceDetail}>{activeSet.crop}{!usingManagedDevices ? ' · ' + (targetContext.period === 'day' ? 'Day' : 'Night') + ' targets' : ''}</Text>}
                    </View>
                    {showCompactIllustration && <DashboardDeviceIllustration theme={theme} width={88} deviceKey={activeSensorSetId} />}
                  </View>
                </View>
                {showIllustration && <>
                  <DashboardDeviceIllustration theme={theme} width={desktop ? 156 : 120} deviceKey={activeSensorSetId} />
                  <View style={styles.deviceControlSlot}>{deviceControl}</View>
                </>}
              </View>
              {(switchingTo || offline || targetSummary || canAdjust) && <View style={styles.deviceFooter} testID="dashboard-device-footer">
                {switchingTo ? <View style={styles.targetSummary}>
                  <ActivityIndicator size="small" color={theme.primary} />
                  <Text accessibilityLiveRegion="polite" style={styles.summaryText}>
                    {switchingTo === 'local' ? 'Switching to Direct…' : switchingTo === 'cloud' ? 'Switching to Cloud…' : 'Switching to Auto…'}
                  </Text>
                </View> : offline ? <View style={styles.targetSummary} testID="dashboard-device-offline">
                  <CloudOff size={16} color={theme.danger} />
                  <Text accessibilityLiveRegion="polite" style={[styles.summaryText, { color: theme.danger }]}>Device offline</Text>
                </View> : targetSummary && <View style={styles.targetSummary}>
                  <CircleCheck size={16} color={theme.primary} />
                  <Text style={styles.summaryText}>{targetSummary}</Text>
                </View>}
                {canAdjust && <PressableScale accessibilityRole="button" onPress={adjust}
                  style={[styles.deviceSwitch, styles.thresholdButton]} testID="dashboard-adjust-thresholds">
                  <Text style={styles.deviceSwitchText}>Adjust thresholds</Text>
                </PressableScale>}
              </View>}
              {!switchingTo && (localStatus || (cloudError && (live || localStatus))) && <View>
                {cloudError && <View style={[styles.connectionLine, styles.connectionCopy]}>
                  <CloudOff size={14} color={theme.danger} />
                  <Text style={[styles.secondary, styles.connectionText]}>Cloud connection unavailable</Text>
                </View>}
                {localStatus && <View style={styles.connectionLine} testID="dashboard-local-status">
                  <View style={styles.connectionCopy}>
                    <WifiOff size={14} color={theme.danger} />
                    <Text style={[styles.secondary, styles.connectionText]}>{localStatus}</Text>
                  </View>
                  {localPermissionDenied && Platform.OS !== 'web' && <PressableScale accessibilityRole="button"
                    onPress={() => { void Linking.openSettings().catch(() => {}); }} style={styles.deviceSwitch} testID="dashboard-local-settings">
                    <Text style={styles.deviceSwitchText}>Open Settings</Text>
                  </PressableScale>}
                </View>}
              </View>}
            </View>

            {wideOverview && <View style={styles.quickActions}>
              <PressableScale accessibilityRole="button" onPress={() => navigateWithTransition('/plants?view=trends', 'Plant logs', 'tab')} style={styles.actionCard} testID="dashboard-trends">
                <Activity size={21} color={theme.primary} />
                <Text style={styles.actionLabel}>Sensor trends</Text>
                <ArrowRight size={17} color={theme.textSecondary} />
              </PressableScale>
              <PressableScale accessibilityRole="button" onPress={() => navigateWithTransition('/plants', 'Plant logs', 'tab')} style={styles.actionCard} testID="dashboard-plant-logs">
                <ClipboardList size={21} color={theme.primary} />
                <Text style={styles.actionLabel}>Plant logs</Text>
                <ArrowRight size={17} color={theme.textSecondary} />
              </PressableScale>
              <PressableScale accessibilityRole="button" onPress={manageDevices} style={styles.actionCard} testID="dashboard-device-settings">
                <Settings2 size={21} color={theme.primary} />
                <Text style={styles.actionLabel}>Device settings</Text>
                <ArrowRight size={17} color={theme.textSecondary} />
              </PressableScale>
            </View>}
          </View>

          <View style={styles.readings}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>Sensor readings</Text>
            {!activeSet && !loading ? <View style={styles.notice}>
              <Text style={styles.noticeTitle}>No sensor readings yet</Text>
              <Text style={styles.secondary}>{Platform.OS === 'web' ? 'Use the mobile app to pair a device.' : 'Pair a device in Manage devices.'}</Text>
            </View> : null}
            {activeSet && !sensors.length ? <View style={styles.notice}>
              <Text style={styles.noticeTitle}>No enabled sensor channels</Text>
              <Text style={styles.secondary}>Check sensor visibility and device settings.</Text>
            </View> : null}
            {firstLoad && sensors.length > 0 ? <View style={styles.grid} accessibilityState={{ busy: true }}>
              {sensors.map(({ key }) => <View key={key} style={[styles.gridItem, { flexBasis: cardWidth }]}>
                <SkeletonLoader height={compactCards ? 94 : 148} radius={borderRadius.lg} />
              </View>)}
            </View> : null}
            {(current || switchingTo) && sensors.length > 0 && <View style={styles.grid} testID="dashboard-sensor-grid">
              {sensors.map(({ key, config, value, points }) => <View key={key} style={[styles.gridItem, { flexBasis: cardWidth }]}>
                <SensorCard
                  compact={compactCards}
                  thresholds={thresholds}
                  stale={!live}
                  switching={Boolean(switchingTo)}
                  health={current?.sensorStatus?.[SENSOR_HEALTH_KEYS[key]]?.state}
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

      <Modal visible={showDeviceChooser && focused} transparent statusBarTranslucent navigationBarTranslucent animationType="fade"
        onShow={() => closeChooser.current?.focus?.()} onRequestClose={() => setShowDeviceChooser(false)}>
        <View style={styles.chooserOverlay}>
          <Pressable style={StyleSheet.absoluteFill} accessible={false} accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants" tabIndex={-1} onPress={() => setShowDeviceChooser(false)} />
          <View accessibilityViewIsModal style={styles.chooser} testID="dashboard-device-chooser">
            <View style={styles.chooserHeader}>
              <Text accessibilityRole="header" style={styles.chooserTitle}>Switch device</Text>
              <Pressable ref={closeChooser} accessibilityRole="button" accessibilityLabel="Close device chooser"
                onPress={() => setShowDeviceChooser(false)} style={styles.chooserClose}>
                <X size={20} color={theme.textSecondary} />
              </Pressable>
            </View>
            <ScrollView style={styles.deviceList} keyboardShouldPersistTaps="handled">
              {sensorSets.map(set => {
                const selected = set.id === activeSensorSetId;
                return <PressableScale key={set.id} accessibilityRole="button" accessibilityState={{ selected }}
                  onPress={() => {
                    if (!selected) playSelectionHaptic();
                    setActiveSensorSetId(set.id);
                    setShowDeviceChooser(false);
                  }}
                  style={[styles.deviceOption, selected && styles.deviceOptionSelected]}>
                  <View style={styles.deviceCopy}>
                    <Text style={styles.buttonText}>{set.name}</Text>
                    <Text style={styles.secondary}>{set.crop}{assignedSetIds.includes(set.id) ? '' : ' · Unassigned'}</Text>
                  </View>
                  {selected && <CircleCheck size={18} color={theme.primary} />}
                </PressableScale>;
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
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
    deviceCard: { ...surface, paddingHorizontal: desktop ? spacing.lg : 12, paddingTop: desktop ? 12 : spacing.sm, paddingBottom: spacing.xs, gap: spacing.xs, minWidth: 0 },
    deviceWide: { flex: 2 },
    deviceBody: { flexDirection: 'row', gap: spacing.md, alignItems: 'center' },
    deviceCopy: { flex: 1, minWidth: 0, gap: 4 },
    deviceLabelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    deviceLabel: { flexShrink: 1 },
    deviceControlSlot: { flex: 1, minWidth: 0, alignSelf: 'stretch', alignItems: 'flex-end' },
    deviceIdentity: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    secondary: { ...typography.bodySmall, color: theme.textSecondary },
    toolbarTime: { ...typography.bodySmall, color: theme.textSecondary, fontSize: desktop ? 13 : 12, flexShrink: 1 },
    deviceName: { fontFamily: serif, color: theme.text, fontWeight: '700', fontSize: desktop ? 32 : 26, lineHeight: desktop ? 39 : 33, letterSpacing: -0.4 },
    deviceDetail: { ...typography.body, color: theme.textSecondary },
    deviceFooter: { borderTopWidth: 1, borderTopColor: theme.border, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    targetSummary: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flex: 1, flexBasis: 112, minWidth: 0, minHeight: 36 },
    connectionLine: { minHeight: 28, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    connectionCopy: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flex: 1, minWidth: 0 },
    connectionText: { flexShrink: 1 },
    summaryText: { color: theme.text, fontWeight: '700', fontSize: 15, flexShrink: 1 },
    deviceSwitch: { minHeight: 44, justifyContent: 'center', flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    thresholdButton: { marginLeft: 'auto', maxWidth: '100%' },
    deviceSwitchText: { ...buttonLabelAlignment, color: theme.primary, fontSize: 14, fontWeight: '700', flexShrink: 1 },
    chooserOverlay: { flex: 1, justifyContent: desktop ? 'center' : 'flex-end', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.44)', paddingHorizontal: desktop ? inset : 0 },
    chooser: { ...surface, width: '100%', maxWidth: desktop ? 430 : undefined, maxHeight: '78%', paddingHorizontal: spacing.md, paddingTop: spacing.sm, paddingBottom: desktop ? spacing.md : Math.max(spacing.md, safeBottom), borderBottomLeftRadius: desktop ? borderRadius.xl : 0, borderBottomRightRadius: desktop ? borderRadius.xl : 0 },
    chooserHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, marginBottom: spacing.xs },
    chooserTitle: { ...typography.h3, color: theme.text },
    chooserClose: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: borderRadius.md },
    deviceList: { flexGrow: 0, flexShrink: 1 },
    deviceOption: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.sm, paddingVertical: 9, borderRadius: borderRadius.md, minHeight: 48 },
    deviceOptionSelected: { backgroundColor: theme.surfaceLight },
    buttonText: { fontSize: 14, color: theme.text, fontWeight: '700' },
    quickActions: { flex: 1, gap: spacing.sm },
    actionCard: { ...surface, minHeight: 44, flexGrow: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
    actionLabel: { flex: 1, color: theme.text, fontSize: 16, fontWeight: '700', lineHeight: 20 },
    notice: { ...surface, padding: spacing.md, gap: spacing.sm },
    noticeTitle: { ...typography.h4, color: theme.text },
    readings: { gap: spacing.sm },
    sectionTitle: { ...typography.h2, color: theme.text },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: cardGap },
    gridItem: { flexGrow: 1, flexShrink: 1, minWidth: 0 },
  });
}
