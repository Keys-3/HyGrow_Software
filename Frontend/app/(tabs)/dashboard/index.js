import { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Activity, ArrowRight, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, CircleCheck, ClipboardList, CloudOff, Settings2, Sprout, WifiOff, X } from 'lucide-react-native';
import { useIsFocused, useRouter } from 'expo-router';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DashboardAlerts } from '../../../src/components/DashboardAlerts';
import { TelemetrySourceIcon } from '../../../src/components/TelemetrySourceIcon';
import DashboardDeviceIllustration from '../../../src/components/DashboardDeviceIllustration';
import { DashboardLoadingSkeleton } from '../../../src/components/DashboardLoadingSkeleton';
import { DashboardDeviceSetup } from '../../../src/components/DashboardDeviceSetup';
import { PressableScale } from '../../../src/components/PressableScale';
import SensorCard from '../../../src/components/SensorCard';
import SkeletonLoader from '../../../src/components/SkeletonLoader';
import { playSelectionHaptic } from '../../../src/utils/touchFeedback';
import StatusBadge from '../../../src/components/StatusBadge';
import { useNavigationTransition, useOpenDeviceScreen } from '../../../src/components/transitions/ScreenTransitionProvider';
import { useAccountWorkspace } from '../../../src/components/AccountWorkspace';
import { useMultiSensorSets } from '../../../src/hooks/useMultiSensorSets';
import { refreshOwnedDevices } from '../../../src/store/deviceDirectory';
import { borderRadius, buttonLabelAlignment, spacing, typography, useThemeColors } from '../../../src/theme/theme';
import { getDesktopSidebarMetrics } from '../../../src/utils/appNavigation';
import { SENSOR_CONFIG } from '../../../src/utils/constants';
import { formatSensorValue, getSensorStatus } from '../../../src/utils/helpers';
import { targetStatus } from '../../../src/utils/plantThresholds';
import { SENSOR_CHANNELS } from '../../../src/utils/sensorPreferences';
import { alertEligible, formatSampleAge, freshness, SENSOR_HEALTH_KEYS, telemetrySourceName } from '../../../src/utils/telemetry';
import { DASHBOARD_SENSOR_MIN_HEIGHT, dashboardPageLayout, dashboardSensorRows, mobileReadingHeight, sensorPriority } from '../../../src/utils/dashboardLayout';
import { dashboardTrendPoints, recentDashboardHistory } from '../../../src/utils/dashboardTelemetry';

const dashboardLabels = { ...SENSOR_CHANNELS, tds: 'Total dissolved solids', vpd: 'Vapor pressure deficit' };
const MAX_CONTENT_WIDTH = 1460;
const sampleTimeFormat = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });

function ReadingTimestamp({ reading, style }) {
  const timestamp = reading?.lastSensorTimestamp;
  const sampledAt = timestamp ? Date.parse(timestamp) : NaN;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!Number.isFinite(sampledAt)) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(timer);
  }, [sampledAt]);
  if (!Number.isFinite(sampledAt)) return null;
  const { sampleAgeMs } = freshness(reading, now);
  return <Text style={style} testID="dashboard-reading-time">
    Updated {sampleTimeFormat.format(sampledAt)}{Number.isFinite(sampleAgeMs) ? ' · ' + formatSampleAge(sampleAgeMs) : ''}
  </Text>;
}

function SensorPages({ rows, width, perPage, pageCount, styles, accent, onLayout, children: renderRow }) {
  const scroll = useRef(null);
  const drag = useRef(null);
  const [currentPage, setPage] = useState(0);
  const reduced = useReducedMotion();
  if (pageCount === 1) return (
    <View style={styles.grid} testID="dashboard-sensor-grid" onLayout={onLayout}>
      {rows.map(row => renderRow(row, true, rows.length))}
    </View>
  );

  const navigate = step => {
    const next = (currentPage + step + pageCount) % pageCount;
    scroll.current?.scrollTo({ x: next * width, y: 0, animated: !reduced && Math.abs(next - currentPage) === 1 });
  };
  // Touch and trackpads use native scrolling. A mouse drag should never open the chart.
  const mouse = Platform.OS !== 'web' ? {} : {
    onPointerDown: event => {
      if (event.pointerType === 'mouse' && event.button === 0) drag.current = { x: event.clientX, y: event.clientY };
    },
    onPointerMove: event => {
      const start = drag.current;
      if (!start || !event.buttons || start.captured) return;
      const dx = Math.abs(event.clientX - start.x);
      if (dx > 9 && dx > Math.abs(event.clientY - start.y)) {
        start.captured = true;
        event.currentTarget.setPointerCapture(event.pointerId);
      }
    },
    onPointerCancel: () => { drag.current = null; },
    onPointerUp: event => {
      const start = drag.current;
      drag.current = null;
      if (start?.captured && Math.abs(event.clientX - start.x) > 36) navigate(event.clientX < start.x ? 1 : -1);
    },
  };
  return <>
    <View style={styles.pages} onLayout={onLayout} testID="dashboard-sensor-grid" {...mouse}>
      <ScrollView horizontal pagingEnabled ref={scroll} showsHorizontalScrollIndicator={false}
        testID="dashboard-sensor-pager" directionalLockEnabled scrollEventThrottle={32}
        onScroll={({ nativeEvent }) => setPage(Math.max(0, Math.min(pageCount - 1, Math.round(nativeEvent.contentOffset.x / width))))}>
        {Array.from({ length: pageCount }, (_, i) => (
          <View key={i} style={[styles.grid, { width }]} aria-hidden={i !== currentPage}
            importantForAccessibility={i === currentPage ? 'auto' : 'no-hide-descendants'}>
            {rows.slice(i * perPage, (i + 1) * perPage).map(row => renderRow(row, i === currentPage, Math.min(perPage, rows.length - i * perPage)))}
          </View>
        ))}
      </ScrollView>
    </View>
    <View style={styles.pager}>
      <PressableScale accessibilityRole="button" accessibilityLabel="Previous sensors" style={styles.pageButton}
        onPress={() => navigate(-1)}>
        <ChevronLeft size={18} color={accent} />
      </PressableScale>
      <Text style={styles.secondary} accessibilityLiveRegion="polite">Sensors · {currentPage + 1} of {pageCount}</Text>
      <PressableScale accessibilityRole="button" accessibilityLabel="Next sensors" style={styles.pageButton}
        onPress={() => navigate(1)}>
        <ChevronRight size={18} color={accent} />
      </PressableScale>
    </View>
  </>;
}

export default function DashboardScreen() {
  const router = useRouter();
  const focused = useIsFocused();
  const workspace = useAccountWorkspace();
  const navigateWithTransition = useNavigationTransition();
  const openDeviceScreen = useOpenDeviceScreen();
  const theme = useThemeColors('dashboard');
  const { width: windowWidth, height: windowHeight, fontScale } = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();
  const desktop = windowWidth >= 768;
  const inset = windowWidth >= 1100 ? spacing.lg : spacing.md;
  const [viewport, setViewport] = useState(0);
  const [readingsTop, setReadingsTop] = useState(0);
  const [gridTop, setGridTop] = useState(0);
  const [contentWidth, setContentWidth] = useState(null);
  const [showDeviceChooser, setShowDeviceChooser] = useState(false);
  const closeChooser = useRef(null);
  useEffect(() => { if (!focused) setShowDeviceChooser(false); }, [focused]);
  const {
    sensorSets, activeSet, activeTelemetry: current, source,
    localError, cloudError, activeSetAlerts, history, visibleSensorKeys, targetContext,
    loading, deviceDirectoryConfirmed, deviceDirectoryError, mode, switchingTo, isOffline, isLastKnown, selectDevice, refresh,
  } = useMultiSensorSets();

  const connected = source === 'local' || source === 'cloud';
  const live = connected && !isLastKnown;
  const firstLoad = loading && !current && !switchingTo;
  const activeSource = connected ? source : null;
  const availableWidth = contentWidth ?? Math.min(MAX_CONTENT_WIDTH, windowWidth - (desktop ? getDesktopSidebarMetrics(windowWidth).reservedWidth : 0)) - inset * 2;
  const short = desktop && windowHeight < 685;
  const cardGap = short ? 8 : availableWidth >= 1000 ? spacing.md : availableWidth >= 560 ? 12 : spacing.sm;
  const wideOverview = availableWidth >= 770 * Math.max(1, fontScale);
  // Let the station and its three shortcuts grow together on taller displays.
  const roomy = wideOverview && windowHeight >= 720;
  const overviewHeight = wideOverview ? Math.min(216, Math.round(windowHeight * .27)) : 0;
  const showQuickActions = availableWidth >= 540 * Math.max(1, fontScale);
  const styles = useMemo(() => createStyles(theme, desktop, inset, cardGap, bottom, roomy), [theme, desktop, inset, cardGap, bottom, roomy]);
  const deviceWidth = wideOverview ? (availableWidth - cardGap) * 2 / 3 : availableWidth;
  const showIllustration = Boolean(activeSet && deviceWidth >= 570 * Math.max(1, fontScale));
  const showCompactIllustration = Boolean(activeSet && !showIllustration && deviceWidth >= 270 * Math.max(1, fontScale));
  const manageDevices = () => openDeviceScreen('/manage-devices');
  const adjust = () => {
    if (activeSet?.deviceId) {
      openDeviceScreen('/device-thresholds', activeSet.deviceId, 'dashboard');
    } else {
      manageDevices();
    }
  };
  const sourceStatus = activeSource ?? (loading ? 'loading' : isLastKnown ? 'saved' : 'offline');
  const offline = Boolean(activeSet && isOffline && !firstLoad && !switchingTo);
  const localPermissionDenied = Boolean(localError?.includes('Local Network Access is blocked'));
  const localStatus = localError && (!live || localPermissionDenied || mode === 'local')
    ? localPermissionDenied ? (Platform.OS === 'web' ? 'Browser blocked local access' : 'Local network access is blocked')
      : localError.includes('Bonjour discovery') ? 'Local discovery unavailable' : 'Device not found on local Wi-Fi'
    : null;
  const pendingMode = switchingTo ?? mode;
  const noDevices = deviceDirectoryConfirmed && !deviceDirectoryError && !loading && !sensorSets.length;
  const directoryUnavailable = !activeSet && Boolean(deviceDirectoryError);
  const showDeviceDashboard = !noDevices && !directoryUnavailable;
  const status = activeSet
    ? switchingTo || loading ? pendingMode === 'auto' ? 'Connecting…' : 'Connecting to ' + telemetrySourceName(pendingMode) + '…'
      : connected ? telemetrySourceName(activeSource) + ' connected'
      : mode !== 'auto' ? telemetrySourceName(mode) + ' unavailable' : isLastKnown ? 'Saved readings' : 'Device offline'
    : directoryUnavailable ? 'Device list unavailable' : noDevices ? 'No device paired' : 'Loading devices';

  const thresholds = targetContext?.thresholds ?? activeSet?.thresholds;
  const sensors = useMemo(() => {
    const recent = recentDashboardHistory(history);
    const readings = visibleSensorKeys.filter(key => SENSOR_CONFIG[key]).map(key => {
      const config = SENSOR_CONFIG[key];
      const value = current?.[key] ?? null;
      const range = thresholds?.[key];
      const status = !live || switchingTo ? 'unknown' : range ? targetStatus(value, range)
        : thresholds ? 'unknown' : getSensorStatus(key, value);
      return {
        key, config, value, status, health: current?.sensorStatus?.[SENSOR_HEALTH_KEYS[key]]?.state,
        points: dashboardTrendPoints(recent, key),
      };
    });
    if (live && !switchingTo) readings.sort((a, b) => sensorPriority(a) - sensorPriority(b));
    return readings;
  }, [history, visibleSensorKeys, current, thresholds, live, switchingTo]);

  const targets = live && !switchingTo ? sensors.filter(({ key }) => thresholds?.[key] && alertEligible(current, key)) : [];
  const outside = targets.filter(({ status }) => status === 'warning' || status === 'critical');
  const [outsideOnly, setOutsideOnly] = useState(false);
  const filtering = outsideOnly && outside.length > 0;
  useEffect(() => { setOutsideOnly(false); }, [activeSet?.id, focused]);
  useEffect(() => { if (!outside.length) setOutsideOnly(false); }, [outside.length]);
  const displayed = filtering ? outside : sensors;
  let nextSensor = 0;
  const sensorRows = dashboardSensorRows(displayed.length, availableWidth, cardGap, fontScale, desktop).map(count => {
    const row = displayed.slice(nextSensor, nextSensor + count);
    nextSensor += count;
    return row;
  });
  const widestRow = sensorRows[0]?.length || 1;
  const compactCards = (availableWidth - cardGap * (widestRow - 1)) / widestRow < (desktop ? 242 : 208) * Math.max(1, fontScale);
  const gridHeight = viewport - readingsTop - gridTop - Math.max(desktop ? spacing.sm : spacing.md, bottom);
  const { perPage, pageCount, tight: compactHeight } = dashboardPageLayout(sensorRows.length, desktop ? 0 : gridHeight, cardGap, fontScale);
  const rowHeight = (gridHeight + cardGap) / Math.max(1, sensorRows.length) - cardGap;
  const tight = !desktop && (compactHeight || (filtering && rowHeight < DASHBOARD_SENSOR_MIN_HEIGHT));
  const minCardHeight = desktop ? Math.max(156, Math.min(DASHBOARD_SENSOR_MIN_HEIGHT, Math.floor(rowHeight))) : tight ? 98 : 156;
  const canAdjust = Boolean(activeSet?.deviceId);
  if (!desktop && !activeSet && loading) return <DashboardLoadingSkeleton />;

  const showLocalSettings = localPermissionDenied && Platform.OS !== 'web';
  const statusAboveStation = showIllustration && wideOverview && !showLocalSettings;
  const stationWidth = Math.min(short ? 164 : roomy ? Math.round(overviewHeight * 1.08) : 210, Math.floor(deviceWidth * .30));
  const connectionNotice = !switchingTo && (localStatus || (cloudError && live)) ? (
    <View style={styles.connectionNotice}>
      {cloudError && <View style={styles.connectionLine}>
        <CloudOff size={14} color={theme.danger} />
        <Text style={styles.connectionText}>Cloud connection unavailable</Text>
      </View>}
      {localStatus && <View style={styles.connectionLine} testID="dashboard-local-status">
        <WifiOff size={14} color={theme.danger} />
        <Text style={styles.connectionText}>{localStatus}</Text>
      </View>}
      {showLocalSettings && <PressableScale accessibilityRole="button"
        onPress={() => { void Linking.openSettings().catch(() => {}); }} style={styles.deviceSwitch} testID="dashboard-local-settings">
        <Text style={styles.deviceSwitchText}>Open Settings</Text>
      </PressableScale>}
    </View>
  ) : null;

  const deviceControl = <PressableScale accessibilityRole="button"
    accessibilityState={sensorSets.length ? { expanded: showDeviceChooser } : undefined}
    onPress={() => sensorSets.length ? setShowDeviceChooser(true) : manageDevices()}
    style={[styles.deviceSwitch, styles.deviceAction]} testID="dashboard-device-control">
    <Text style={styles.deviceSwitchText}>{sensorSets.length ? 'Switch device' : 'Manage devices'}</Text>
    {sensorSets.length > 0 && <ChevronDown size={16} color={theme.accent} />}
  </PressableScale>;

  return (
    <View style={styles.container}>
      <View style={styles.toolbar} testID="dashboard-toolbar">
        <View style={styles.toolbarContext}>
          {desktop && <Text accessibilityRole="header" style={styles.title}>Dashboard</Text>}
          <View accessibilityLiveRegion="polite">
            <StatusBadge label={status} status={switchingTo || loading ? 'local' : connected ? 'online' : 'offline'} />
          </View>
          <ReadingTimestamp reading={current} style={styles.toolbarTime} />
        </View>
        {(desktop || workspace) && <View style={styles.toolbarActions}>
          {activeSet &&
            <TelemetrySourceIcon source={sourceStatus} localError={localError} firmwareVersion={current?.firmwareVersion}
              switchingTo={switchingTo} offline={offline} onConnected={refresh} />}
          {desktop && <DashboardAlerts alerts={activeSetAlerts} deviceName={activeSet?.name} onAdjust={adjust} />}
        </View>}
      </View>

      <ScrollView
        style={styles.scroll}
        testID="dashboard-scroll"
        onLayout={event => setViewport(Math.floor(event.nativeEvent.layout.height))}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.sections} onLayout={event => setContentWidth(event.nativeEvent.layout.width)} testID="dashboard-content">
          {!desktop && <Text accessibilityRole="header" style={styles.title}>Dashboard</Text>}

          {noDevices && workspace && <View style={styles.notice}>
            <Text style={styles.noticeTitle}>No device paired for {workspace.account.name}</Text>
            <Text style={[styles.secondary, styles.noticeMessage]}>Devices will appear here once this farmer pairs a device.</Text>
          </View>}
          {noDevices && !workspace && <DashboardDeviceSetup wide={wideOverview} compact={!showQuickActions}
            windowHeight={windowHeight} onAddDevice={manageDevices} />}
          {directoryUnavailable && <View style={styles.notice}>
            <Text role="alert" style={styles.noticeTitle}>Could not load your devices</Text>
            <Text style={[styles.secondary, styles.noticeMessage]}>{deviceDirectoryError}</Text>
            <PressableScale accessibilityRole="button" disabled={loading} onPress={() => { void (workspace ? refresh() : refreshOwnedDevices()); }}
              style={styles.deviceSwitch}>
              <Text style={styles.deviceSwitchText}>Retry device list</Text>
            </PressableScale>
          </View>}
          {showDeviceDashboard && <View style={[styles.overview, wideOverview && styles.horizontalOverview, wideOverview && { minHeight: overviewHeight }]}>
            <View style={[styles.deviceCard, wideOverview && styles.deviceWide]} testID="dashboard-device"
              {...(Platform.OS === 'web' && { dataSet: { hygrowPanel: 'true' } })}>
              <View style={styles.deviceContent}>
                <View style={styles.deviceBody}>
                  <View style={styles.deviceCopy}>
                    <View style={styles.deviceIdentity}>
                      <View style={styles.deviceCopy}>
                        <Text accessibilityRole="header" style={styles.deviceName}>{activeSet?.name ?? (loading ? 'Loading devices' : 'No device')}</Text>
                        {activeSet && <View style={styles.cropLine}>
                          {wideOverview && activeSet.crop ? <Sprout size={16} color={theme.accent} /> : null}
                          <Text style={styles.deviceDetail}>{activeSet.crop}</Text>
                        </View>}
                      </View>
                      {showCompactIllustration && <DashboardDeviceIllustration theme={theme} width={deviceWidth < 320 ? 78 : 104} deviceKey={activeSet.id} />}
                    </View>
                  </View>
                </View>
                <View style={styles.deviceFooter} testID="dashboard-device-footer">
                  <View style={styles.deviceActions}>
                    {deviceControl}
                    {canAdjust && <PressableScale accessibilityRole="button" onPress={adjust}
                      style={[styles.deviceSwitch, styles.deviceAction, styles.thresholdAction]} testID="dashboard-adjust-thresholds">
                      <Settings2 size={17} color={theme.accent} />
                      <Text style={styles.deviceSwitchText}>Adjust thresholds</Text>
                    </PressableScale>}
                  </View>
                  {!statusAboveStation && connectionNotice}
                </View>
              </View>
              {showIllustration && <View style={[styles.station, { width: stationWidth }]}>
                {statusAboveStation && connectionNotice}
                <DashboardDeviceIllustration theme={theme} deviceKey={activeSet.id} width={stationWidth} />
              </View>}
            </View>

            {showQuickActions && <View style={[styles.quickActions, !wideOverview && styles.inlineActions]}>
              <PressableScale accessibilityRole="button" onPress={() => navigateWithTransition('/plant-log?view=trends', 'Plant logs', 'section')} style={[styles.actionCard, !wideOverview && styles.inlineAction]} testID="dashboard-trends" {...(Platform.OS === 'web' && { dataSet: { hygrowPanel: 'true' } })}>
                <View style={[styles.actionIcon, { backgroundColor: theme.surfaceLight }]}><Activity size={20} color={theme.info} /></View>
                <Text style={styles.actionLabel}>Sensor trends</Text>
                <ArrowRight size={17} color={theme.textSecondary} />
              </PressableScale>
              <PressableScale accessibilityRole="button" onPress={() => navigateWithTransition('/plants', 'Plant logs', 'tab')} style={[styles.actionCard, !wideOverview && styles.inlineAction]} testID="dashboard-plant-logs" {...(Platform.OS === 'web' && { dataSet: { hygrowPanel: 'true' } })}>
                <View style={[styles.actionIcon, { backgroundColor: theme.activeTint }]}><ClipboardList size={20} color={theme.accent} /></View>
                <Text style={styles.actionLabel}>Plant logs</Text>
                <ArrowRight size={17} color={theme.textSecondary} />
              </PressableScale>
              <PressableScale accessibilityRole="button" onPress={manageDevices} style={[styles.actionCard, !wideOverview && styles.inlineAction]} testID="dashboard-device-settings" {...(Platform.OS === 'web' && { dataSet: { hygrowPanel: 'true' } })}>
                <View style={[styles.actionIcon, { backgroundColor: theme.warm }]}><Settings2 size={20} color={theme.warning} /></View>
                <Text style={styles.actionLabel}>Device settings</Text>
                <ArrowRight size={17} color={theme.textSecondary} />
              </PressableScale>
            </View>}
          </View>}

          {showDeviceDashboard && <View style={styles.readings} onLayout={event => setReadingsTop(Math.ceil(event.nativeEvent.layout.y))}>
            <View style={styles.readingsHeader}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>
                {isLastKnown && !switchingTo ? 'Saved readings' : 'Sensor readings'}
              </Text>
              {outside.length ? (
                <PressableScale accessibilityRole="button" aria-pressed={filtering}
                  accessibilityState={{ selected: filtering }} testID="dashboard-outside-range"
                  accessibilityLabel={filtering ? 'Show all sensor readings' : 'Show only readings outside the target range'}
                  onPress={() => setOutsideOnly(value => !value)}
                  style={[styles.rangeFilter, filtering && styles.rangeFilterActive]}>
                  {filtering ? <X size={16} color={theme.text} /> : <CircleAlert size={16} color={theme.warning} />}
                  <Text style={styles.summaryText}>{filtering ? 'Show all' : outside.length + ' outside range'}</Text>
                </PressableScale>
              ) : targets.length ? (
                <View style={styles.targetSummary}>
                  <CircleCheck size={16} color={theme.success} />
                  <Text style={styles.summaryText}>{targets.length} in range</Text>
                </View>
              ) : null}
            </View>
            {activeSet && offline && !current && sensors.length > 0 ? <View style={styles.notice}>
              <Text style={styles.noticeTitle}>No readings yet</Text>
              <Text style={[styles.secondary, styles.noticeMessage]}>Check the reading source and device connection.</Text>
              <PressableScale accessibilityRole="button" onPress={manageDevices} style={styles.deviceSwitch}>
                <Text style={styles.deviceSwitchText}>Check device connection</Text>
              </PressableScale>
            </View> : null}
            {activeSet && !sensors.length ? <View style={styles.notice}>
              <Text style={styles.noticeTitle}>No enabled sensor channels</Text>
              <Text style={[styles.secondary, styles.noticeMessage]}>Check sensor visibility and device settings.</Text>
              <PressableScale accessibilityRole="button" onPress={() => router.push('/settings?section=sensors')}
                style={styles.deviceSwitch}>
                <Text style={styles.deviceSwitchText}>Open sensor settings</Text>
              </PressableScale>
            </View> : null}
            {firstLoad && sensors.length > 0 ? <View style={styles.grid} accessibilityState={{ busy: true }} onLayout={event => setGridTop(Math.ceil(event.nativeEvent.layout.y))}>
              {sensorRows.slice(0, perPage).map(row => <View key={row[0].key} style={styles.sensorRow}>
                {row.map(({ key }) => <View key={key} style={styles.gridItem}>
                  <SkeletonLoader height={minCardHeight} radius={borderRadius.lg} />
                </View>)}
              </View>)}
            </View> : null}
            {(current || switchingTo) && sensors.length > 0 && <SensorPages
              key={[activeSet?.id, filtering, perPage, pageCount, availableWidth].join(':')}
              rows={sensorRows} width={availableWidth} perPage={perPage} pageCount={pageCount}
              styles={styles} accent={theme.accent} onLayout={event => setGridTop(Math.ceil(event.nativeEvent.layout.y))}>
              {(row, active, pageRows) => {
                const height = desktop ? rowHeight : mobileReadingHeight(pageRows, gridHeight, cardGap, pageCount > 1);
                const scaledHeight = height / Math.max(1, fontScale);
                const inline = !desktop && (height ? scaledHeight < 175 : tight);
                const compact = compactCards || (!inline && scaledHeight < DASHBOARD_SENSOR_MIN_HEIGHT);
                return <View key={row[0].key} style={[styles.sensorRow, styles.liveSensorRow,
                  !desktop && pageRows === 1 && { flexGrow: 0 }]}>
                  {row.map(({ key, config, value, points, status, health }) => <View key={key} style={[styles.gridItem, filtering && styles.filteredCard]}>
                    <SensorCard
                      active={active}
                      minCardHeight={!desktop && pageRows === 1 ? Math.max(minCardHeight, height) : minCardHeight}
                      compact={compact}
                      tight={inline}
                      thresholds={thresholds}
                      stale={!live}
                      switching={Boolean(switchingTo)}
                      provenance={isLastKnown && !switchingTo ? 'Saved' : undefined}
                      status={status}
                      health={health}
                      adviceEligible={live && !switchingTo && alertEligible(current, key)}
                      sensorKey={key}
                      value={value}
                      displayValue={formatSensorValue(key, value)}
                      unit={config.unit}
                      label={inline && availableWidth / widestRow < 290 && (key === 'tds' || key === 'vpd')
                        ? key.toUpperCase() : dashboardLabels[key] ?? config.label}
                      color={theme.sensor?.[key] ?? config.color}
                      recentReadings={points}
                      onPress={() => router.push({ pathname: '/dashboard/[sensorId]', params: { sensorId: key, ...(workspace && activeSet?.deviceId && { deviceId: activeSet.deviceId }) } })}
                    />
                  </View>)}
                </View>;
              }}
            </SensorPages>}
          </View>}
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
                const selected = set.id === activeSet?.id;
                return <PressableScale key={set.id} accessibilityRole="button" accessibilityState={{ selected }}
                  onPress={() => {
                    if (!selected) playSelectionHaptic();
                    selectDevice(set.deviceId);
                    setShowDeviceChooser(false);
                  }}
                  style={[styles.deviceOption, selected && styles.deviceOptionSelected]}>
                  <View style={styles.deviceCopy}>
                    <Text style={styles.buttonText}>{set.name}</Text>
                    <Text style={styles.secondary}>{set.crop}</Text>
                  </View>
                  {selected && <CircleCheck size={18} color={theme.accent} />}
                </PressableScale>;
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function createStyles(theme, desktop, inset, cardGap, safeBottom, roomy) {
  const surface = { backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.lg };
  const serif = Platform.select({ web: 'Fraunces, Georgia, serif', ios: 'Georgia', android: 'serif' });
  return StyleSheet.create({
    container: { flex: 1, minWidth: 0 },
    toolbar: { alignSelf: 'center', width: '100%', maxWidth: MAX_CONTENT_WIDTH, paddingHorizontal: inset, paddingVertical: spacing.sm, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, zIndex: 2 },
    toolbarContext: { flexShrink: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: desktop ? spacing.md : spacing.sm, rowGap: spacing.xs },
    toolbarActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    scroll: { flex: 1, minWidth: 0 },
    content: { flexGrow: 1, width: '100%', alignSelf: 'center', maxWidth: MAX_CONTENT_WIDTH, paddingHorizontal: inset, paddingTop: 0, paddingBottom: Math.max(desktop ? spacing.sm : spacing.md, safeBottom) },
    sections: { flexGrow: 1, gap: desktop ? cardGap : 12 },
    title: { color: theme.text, fontFamily: serif, fontSize: desktop ? 32 : 28, lineHeight: desktop ? 44 : 36, fontWeight: '700', letterSpacing: desktop ? -1.5 : -0.8 },
    overview: { gap: desktop ? spacing.md : spacing.sm },
    horizontalOverview: { flexDirection: 'row', alignItems: 'stretch' },
    deviceCard: { ...surface, flexDirection: 'row', overflow: 'hidden', backgroundColor: theme.surface, minWidth: 0 },
    deviceContent: { flex: 1, minWidth: 0, justifyContent: 'center', paddingHorizontal: desktop ? spacing.lg : 12, paddingVertical: roomy ? 20 : desktop && cardGap <= 8 ? spacing.sm : spacing.md, gap: roomy ? 12 : spacing.sm },
    station: { alignItems: 'center', justifyContent: 'center', marginRight: spacing.sm, gap: spacing.xs },
    deviceWide: { flex: 2 },
    deviceBody: { flexDirection: 'row', gap: spacing.md, alignItems: 'center' },
    deviceCopy: { flex: 1, minWidth: 0, gap: 4 },
    deviceIdentity: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    secondary: { ...typography.bodySmall, fontSize: 14, color: theme.textSecondary },
    toolbarTime: { ...typography.bodySmall, color: theme.textSecondary, fontWeight: '500', fontSize: desktop ? 14 : 12, flexShrink: 1 },
    deviceName: { fontFamily: serif, color: theme.text, fontWeight: '700', fontSize: desktop ? 30 : 24, lineHeight: desktop ? 36 : 32, letterSpacing: -0.4 },
    cropLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    deviceDetail: { ...typography.bodySmall, flexShrink: 1, fontSize: roomy ? 15 : 14, color: theme.textSecondary },
    deviceFooter: { width: '100%', maxWidth: desktop ? 520 : undefined, borderTopWidth: 1, borderTopColor: theme.border, gap: roomy ? 12 : spacing.sm, paddingTop: roomy ? 12 : spacing.sm },
    pager: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.md },
    pageButton: { ...surface, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    readingsHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, flexWrap: 'wrap' },
    rangeFilter: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: borderRadius.md,
      borderWidth: 1, borderColor: theme.borderStrong, backgroundColor: theme.surface, paddingHorizontal: 12 },
    rangeFilterActive: { borderColor: theme.accent, backgroundColor: theme.activeTint },
    targetSummary: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 24 },
    connectionNotice: { width: '100%', justifyContent: 'center', gap: spacing.xs, minHeight: desktop ? 16 : 28 },
    connectionLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs },
    connectionText: { color: theme.textSecondary, fontSize: desktop ? 12 : 13, lineHeight: 16, flexShrink: 1, textAlign: 'center' },
    summaryText: { color: theme.text, fontWeight: '700', fontSize: 14, flexShrink: 1 },
    deviceSwitch: { minHeight: 44, justifyContent: 'center', flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    deviceActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    deviceAction: { flexGrow: 1, flexBasis: desktop ? 152 : 118, minHeight: 48,
      gap: desktop ? spacing.sm : spacing.xs, paddingVertical: spacing.sm, paddingHorizontal: desktop ? 12 : 8,
      borderWidth: 1, borderColor: theme.borderStrong, borderRadius: borderRadius.md, backgroundColor: theme.surfaceLight },
    thresholdAction: { backgroundColor: 'transparent' },
    deviceSwitchText: { ...buttonLabelAlignment, color: theme.accent, fontSize: 14, fontWeight: '700', flexShrink: 1 },
    chooserOverlay: { flex: 1, justifyContent: desktop ? 'center' : 'flex-end', alignItems: 'center', backgroundColor: theme.overlay, paddingHorizontal: desktop ? inset : 0 },
    chooser: { ...surface, width: '100%', maxWidth: desktop ? 430 : undefined, maxHeight: '78%', paddingHorizontal: spacing.md, paddingTop: spacing.sm, paddingBottom: desktop ? spacing.md : Math.max(spacing.md, safeBottom), borderBottomLeftRadius: desktop ? borderRadius.xl : 0, borderBottomRightRadius: desktop ? borderRadius.xl : 0 },
    chooserHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, marginBottom: spacing.xs },
    chooserTitle: { ...typography.h3, color: theme.text },
    chooserClose: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: borderRadius.md },
    deviceList: { flexGrow: 0, flexShrink: 1 },
    deviceOption: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.sm, paddingVertical: 9, borderRadius: borderRadius.md, minHeight: 48 },
    deviceOptionSelected: { backgroundColor: theme.activeTint },
    buttonText: { fontSize: 14, color: theme.text, fontWeight: '700' },
    quickActions: { flex: 1, gap: spacing.sm },
    inlineActions: { flexDirection: 'row', flex: 0 },
    actionCard: { ...surface, minHeight: 44, flexGrow: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: desktop ? spacing.lg : spacing.md, paddingVertical: spacing.xs },
    inlineAction: { flex: 1, minWidth: 0, paddingHorizontal: spacing.sm, gap: spacing.sm },
    actionIcon: { width: roomy ? 40 : 36, height: roomy ? 40 : 36, alignItems: 'center', justifyContent: 'center', borderRadius: borderRadius.md, backgroundColor: theme.surfaceLight },
    actionLabel: { flex: 1, color: theme.text, fontSize: 16, fontWeight: '700', lineHeight: 20 },
    notice: { ...surface, padding: spacing.md, gap: spacing.sm },
    noticeMessage: { textAlign: 'center' },
    noticeTitle: { ...typography.h4, color: theme.text, textAlign: 'center' },
    readings: { flexGrow: 1, gap: spacing.sm },
    sectionTitle: { ...typography.h2, fontSize: 20, color: theme.text },
    pages: { flexGrow: 1, minWidth: 0, width: '100%' },
    grid: { flexGrow: 1, gap: cardGap },
    sensorRow: { flexDirection: 'row', gap: cardGap },
    liveSensorRow: { flexGrow: 1, alignItems: 'stretch' },
    gridItem: { flex: 1, minWidth: 0 },
    filteredCard: { maxWidth: 520 },
  });
}
