import { targetStatus } from '../../../src/utils/plantThresholds';
/**
 * HyGrow — Enterprise Nature-Tech Dashboard
 *
 * Modern Nature-Tech SaaS aesthetic inspired by Linear, Stripe, and AgriVision:
 * - Forest Green & Sage accents
 * - Clean off-white background with crisp white cards
 * - Real-time IoT sensor telemetry grid with sparklines
 */

import { useMemo, useState } from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  Platform,
  useWindowDimensions,
} from 'react-native';
import {
  Radio,
  Settings,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  Cpu,
  Layers,
} from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { useShallow } from 'zustand/react/shallow';

import { useMultiSensorSets } from '../../../src/hooks/useMultiSensorSets';
import useAppStore from '../../../src/store/useAppStore';
import { useThemeColors, borderRadius, shadows, spacing, typography } from '../../../src/theme/theme';
import IotConnectionModal from '../../../src/components/IotConnectionModal';
import SkeletonLoader from '../../../src/components/SkeletonLoader';
import SensorCard from '../../../src/components/SensorCard';
import { GlassCard } from '../../../src/components/GlassCard';
import { PressableScale } from '../../../src/components/PressableScale';
import StatusBadge from '../../../src/components/StatusBadge';
import { SagePageHero } from '../../../src/components/SagePageHero';
import { SageFeatureCards } from '../../../src/components/SageFeatureCards';
import {
  SENSOR_CONFIG,
} from '../../../src/utils/constants';
import {
  formatSensorValue,
  getSensorStatus,
} from '../../../src/utils/helpers';
import { alertEligible } from '../../../src/utils/telemetry';
import { resolveSensorDeviceId } from '../../../src/utils/deviceAssignment';
import { useNavigationTransition } from '../../../src/components/transitions/ScreenTransitionProvider';

export default function DashboardScreen() {
  const router = useRouter();
  const navigateWithTransition = useNavigationTransition();
  const {
    sensorSets,
    activeSensorSetId,
    activeSet,
    targetContext,
    activeTelemetry: current,
    deviceId,
    trustedHardwareId,
    localError,
    activeSetAlerts,
    allSetAlertSummaries,
    history: rawHistory,
    visibleSensorKeys,
    loading,
    error,
    refresh,
    isOffline,
    stale,
    isLastKnown,
    setActiveSensorSetId,
  } = useMultiSensorSets();
  const firstLoad = loading && !current;
  const live = !!current && !isOffline && !stale && !isLastKnown;
  const activeSource = live ? current.source : null;
  const [showConnectionModal, setShowConnectionModal] = useState(false);
  const assignedSetIds = useAppStore(useShallow(state => sensorSets
    .filter(set => resolveSensorDeviceId(state, state.user?.id, set.id))
    .map(set => set.id)));

  const themeColors = useThemeColors();
  const { width: windowWidth } = useWindowDimensions();
  const styles = useMemo(() => createStyles(themeColors, windowWidth), [themeColors, windowWidth]);
  const sagePanelGradient = themeColors.isDarkMode
    ? undefined
    : ['rgba(156, 175, 136, 0.3)', 'rgba(187, 201, 168, 0.14)'];
  const sagePanelBorder = themeColors.isDarkMode ? undefined : 'rgba(105, 123, 91, 0.32)';

  const sensorCards = useMemo(() => {
    const recentHistory = rawHistory.slice(-12);

    return visibleSensorKeys.map((key) => {
      const config = SENSOR_CONFIG[key];
      const value = current?.[key] ?? null;
      return {
        key,
        label: config.label,
        value: formatSensorValue(key, value),
        rawValue: value,
        unit: config.unit,
        color: config.color,
        gradient: themeColors.gradients[key] || [config.color, config.color],
        status: value == null ? 'unknown' : activeSet.thresholds[key]
          ? targetStatus(value, activeSet.thresholds[key])
          : getSensorStatus(key, value),
        recentReadings: recentHistory.map(point => ({
          timeMs: point.sampledUptimeMs,
          value: alertEligible(point, key, point.observedAt) ? point[key] : null,
        })),
      };
    });
  }, [current, rawHistory, themeColors, visibleSensorKeys, activeSet]);

  const targetReadings = live ? sensorCards.filter(card => activeSet.thresholds[card.key] && alertEligible(current, card.key)) : [];
  const optimalCount = targetReadings.filter(card => card.status === 'normal').length;
  const heroChannels = ['ph', 'tds', 'temperature', 'humidity'].filter(key => visibleSensorKeys.includes(key));

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl 
          refreshing={loading && !!current}
          onRefresh={refresh} 
          tintColor={themeColors.primary}
          colors={[themeColors.primary]}
        />
      }
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.topControlBar}>
        <View style={styles.topControlLeft}>
          <View style={styles.systemStatusBadge}>
            <View style={[styles.statusPulseDot, { backgroundColor: live ? themeColors.primary : themeColors.textMuted }]} />
            <Text style={styles.statusBadgeText}>
              {live ? 'Live readings' : isLastKnown ? 'Last saved readings' : firstLoad ? 'Loading readings' : 'No live readings'}
            </Text>
          </View>
          {current?.lastSensorTimestamp ? (
            <Text style={styles.lastSyncText}>
              Updated {new Date(current.lastSensorTimestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </Text>
          ) : null}
        </View>
        <View style={styles.topControlRight}>
          <PressableScale
            style={styles.connectionPill}
            onPress={() => setShowConnectionModal(true)}
            accessibilityLabel="Device connection settings"
            activeScale={0.96}
          >
            <Settings size={15} color={themeColors.primary} />
            <Text style={styles.connectionPillText}>
              {activeSource === 'local' ? 'Direct Wi-Fi' : activeSource === 'cloud' ? 'Firebase' : 'Device connection'}
            </Text>
          </PressableScale>
          <PressableScale
            style={styles.syncBtn}
            onPress={refresh}
            activeScale={0.94}
            accessibilityLabel="Refresh readings"
          >
            <RotateCcw size={15} color={themeColors.textSecondary} />
          </PressableScale>
        </View>
      </View>

      <SagePageHero
        title="Dashboard"
        subtitle="View the latest readings from your growing system."
        actionLabel="Refresh telemetry"
        actionIcon={<RotateCcw color={themeColors.actionText} size={22} />}
        onAction={refresh}
        scene="dashboard"
        tickerItems={heroChannels.map(key => SENSOR_CONFIG[key].label)}
        sceneData={Object.fromEntries(heroChannels.map(key => [key, current?.[key] == null ? '—' : `${formatSensorValue(key, current[key])}${SENSOR_CONFIG[key].unit}`]))}
        chips={[
          `${activeSet.name} (${activeSet.crop})`,
          `${targetContext.period} targets · ${targetContext.timeZone}`,
          `${sensorCards.length} sensor channels`,
        ]}
      />

      <SageFeatureCards cards={[
        { tag: 'Readings', title: 'Sensor trends', description: 'View trends for your enabled sensors.', graphic: 'telemetry', onPress: () => navigateWithTransition('/analytics', 'Analytics', 'tab') },
        { tag: 'Settings', title: 'Device connection', description: 'Choose direct Wi-Fi or Firebase.', graphic: 'settings', onPress: () => setShowConnectionModal(true) },
      ]} />

      {/* Multi-Sensor Set Switcher Bar */}
      <View style={styles.sensorSetsContainer}>
        <View style={styles.sensorSetsHeader}>
          <View style={styles.sensorSetsTitleBlock}>
            <Radio size={14} color={themeColors.primary} />
            <Text style={styles.sensorSetsSectionTitle}>ACTIVE SENSOR SETS & ZONES</Text>
          </View>
          <TouchableOpacity
            style={styles.manageSetsBtn}
            onPress={() => navigateWithTransition('/settings', 'Settings', 'tab')}
            accessibilityLabel="Configure sensor sets in settings"
          >
            <Settings size={13} color={themeColors.primary} />
            <Text style={styles.manageSetsBtnText}>Adjust in Settings</Text>
          </TouchableOpacity>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.sensorSetsScroll}
        >
          {sensorSets.map((set) => {
            const isSelected = set.id === activeSensorSetId;
            const summary = allSetAlertSummaries[set.id];
            const hasAlerts = summary && summary.count > 0;
            const isCritical = summary?.hasCritical;
            const assigned = assignedSetIds.includes(set.id);
            const optimal = isSelected && targetReadings.length > 0 && !hasAlerts;

            return (
              <PressableScale
                key={set.id}
                style={[
                  styles.setCard,
                  isSelected && styles.setCardActive,
                  hasAlerts && styles.setCardAlert,
                ]}
                onPress={() => setActiveSensorSetId(set.id)}
                activeScale={0.96}
              >
                <View style={styles.setCardTop}>
                  <View style={styles.setCardStatusRow}>
                    <View
                      style={[
                        styles.setPulseDot,
                        {
                          backgroundColor: hasAlerts
                            ? isCritical
                              ? '#EF4444'
                              : '#F59E0B'
                            : optimal ? '#22C55E' : themeColors.textMuted,
                        },
                      ]}
                    />
                    <Text style={styles.setZoneText}>{set.zone}</Text>
                  </View>
                  {hasAlerts ? (
                    <View
                      style={[
                        styles.setAlertPill,
                        {
                          backgroundColor: isCritical
                            ? 'rgba(239, 68, 68, 0.15)'
                            : 'rgba(245, 158, 11, 0.15)',
                        },
                      ]}
                    >
                      <AlertTriangle size={11} color={isCritical ? '#EF4444' : '#F59E0B'} />
                      <Text
                        style={[
                          styles.setAlertPillText,
                          { color: isCritical ? '#EF4444' : '#F59E0B' },
                        ]}
                      >
                        {summary.count} {summary.count === 1 ? 'Alert' : 'Alerts'}
                      </Text>
                    </View>
                  ) : optimal ? (
                    <View style={styles.setOptimalPill}>
                      <CheckCircle2 size={11} color="#10B981" />
                      <Text style={styles.setOptimalPillText}>OPTIMAL</Text>
                    </View>
                  ) : (
                    <Text style={styles.setZoneText}>{assigned ? (isSelected ? 'Waiting for readings' : 'Assigned') : 'Unassigned'}</Text>
                  )}
                </View>

                <Text
                  style={[styles.setNameText, isSelected && styles.setNameTextActive]}
                  numberOfLines={1}
                >
                  {set.name}
                </Text>
                <Text style={styles.setCropText} numberOfLines={1}>
                  {set.crop}
                </Text>
              </PressableScale>
            );
          })}
        </ScrollView>
      </View>

      {/* Set-Specific Active Alerts Banner */}
      {activeSetAlerts.length > 0 ? (
        <View style={styles.setAlertBanner}>
          <View style={styles.setAlertHeader}>
            <View style={styles.setAlertTitleWrap}>
              <AlertTriangle size={18} color="#EF4444" />
              <Text style={styles.setAlertBannerTitle}>
                {activeSet.name} Active Alerts ({activeSetAlerts.length})
              </Text>
            </View>
            <TouchableOpacity onPress={() => navigateWithTransition('/settings', 'Settings', 'tab')}>
              <Text style={styles.setAlertAdjustLink}>Adjust Thresholds →</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.setAlertList}>
            {activeSetAlerts.map((alert) => (
              <View key={alert.id} style={styles.setAlertItem}>
                <View
                  style={[
                    styles.setAlertBadge,
                    alert.type === 'critical' ? styles.badgeCrit : styles.badgeWarn,
                  ]}
                >
                  <Text style={styles.setAlertBadgeText}>
                    {alert.type.toUpperCase()}
                  </Text>
                </View>
                <Text style={styles.setAlertItemText}>{alert.message}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {/* KPI Overview Summary Ribbon */}
      <View style={styles.kpiRow}>
        <View style={styles.kpiCardWrapper}>
          <GlassCard gradientColors={sagePanelGradient} borderColor={sagePanelBorder} style={styles.kpiCard}>
            <View style={styles.kpiTop}>
              <Text style={styles.kpiLabel}>SYSTEM STATUS</Text>
              <Cpu size={15} color={live ? themeColors.primary : themeColors.textMuted} />
            </View>
            <View style={styles.kpiBottom}>
              <Text style={[styles.kpiValue, { color: live ? themeColors.primary : themeColors.textMuted }]}>
                {live ? 'Live' : isLastKnown ? 'Last saved' : 'Unavailable'}
              </Text>
              <StatusBadge
                label={activeSource === 'local' ? 'Wi-Fi' : activeSource === 'cloud' ? 'Firebase' : isLastKnown ? 'Saved readings' : 'No readings'}
                status={live ? 'normal' : 'neutral'}
              />
            </View>
          </GlassCard>
        </View>

        <View style={styles.kpiCardWrapper}>
          <GlassCard gradientColors={sagePanelGradient} borderColor={sagePanelBorder} style={styles.kpiCard}>
            <View style={styles.kpiTop}>
              <Text style={styles.kpiLabel}>SENSOR TARGETS</Text>
              <Layers size={15} color={themeColors.secondary} />
            </View>
            <View style={styles.kpiBottom}>
              <Text style={styles.kpiValue}>
                {targetReadings.length > 0 ? `${optimalCount} of ${targetReadings.length} optimal` : 'No live targets'}
              </Text>
              <Text style={styles.kpiSub}>
                {targetReadings.length > 0 ? (optimalCount === targetReadings.length ? 'All measured targets in range' : 'Some readings are outside their targets') : sensorCards.length ? 'Waiting for live readings' : 'No enabled sensor channels'}
              </Text>
            </View>
          </GlassCard>
        </View>
      </View>

      {/* Sensor Ingestion Error Banner (only if real configuration issue) */}
      {error && !firstLoad ? (
        <View style={styles.errorCard}>
          <View style={styles.errorHeader}>
            <AlertTriangle size={18} color={themeColors.dangerDark} />
            <Text style={styles.errorTitle}>{deviceId ? 'Device readings unavailable' : 'No device assigned'}</Text>
          </View>
          <Text style={styles.errorText}>{error}</Text>
          {typeof error === 'string' && error.includes('Settings') && (
            <PressableScale
              style={styles.errorButton}
              onPress={() => navigateWithTransition('/(tabs)/settings', 'Settings', 'tab')}
              activeScale={0.96}
            >
              <Text style={styles.errorButtonText}>Configure device in Settings</Text>
            </PressableScale>
          )}
        </View>
      ) : null}

      {sensorCards.length > 0 && isLastKnown && !error ? (
        <View style={styles.placeholderCard}>
          <Text style={styles.placeholderTitle}>Showing last saved readings</Text>
          <Text style={styles.placeholderText}>Fresh readings will appear when the device reconnects.</Text>
        </View>
      ) : null}
      {!current && !firstLoad && !error && sensorCards.length > 0 ? (
        <View style={styles.placeholderCard}>
          <Text style={styles.placeholderTitle}>No sensor readings yet</Text>
          <Text style={styles.placeholderText}>Connect a device to see readings here.</Text>
        </View>
      ) : null}

      {!sensorCards.length && (
        <View style={styles.placeholderCard}>
          <Text style={styles.placeholderTitle}>No enabled sensor channels</Text>
          <Text style={styles.placeholderText}>Check your sensor visibility and device configuration in Settings.</Text>
        </View>
      )}

      {firstLoad && sensorCards.length > 0 ? (
        <View style={styles.cardsGrid} accessibilityLiveRegion="polite" accessibilityState={{ busy: true }}>
          <Text style={styles.loadingLabel}>Loading sensor readings</Text>
          {Array.from({ length: Math.min(4, sensorCards.length) }, (_, index) => (
            <View key={index} style={styles.sensorCardWrap}>
              <SkeletonLoader height={116} radius={borderRadius.lg} />
            </View>
          ))}
        </View>
      ) : null}

      {/* Sensor Cards Telemetry Grid */}
      {current && sensorCards.length > 0 ? (
        <>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Sensor readings</Text>
            <Text style={styles.sectionSubtitle}>
              Recent measured readings by sensor
            </Text>
          </View>

          <View style={styles.cardsGrid}>
            {sensorCards.map((sensor) => (
                <View
                  key={sensor.key}
                  style={styles.sensorCardWrap}
                >
                  <SensorCard
                    thresholds={activeSet.thresholds}
                    stale={stale}
                    sensorKey={sensor.key}
                    value={sensor.rawValue}
                    displayValue={sensor.value}
                    unit={sensor.unit}
                    label={sensor.label}
                    color={sensor.color}
                    gradient={sensor.gradient}
                    recentReadings={sensor.recentReadings}
                    onPress={() => router.push({ pathname: '/dashboard/[sensorId]', params: { sensorId: sensor.key } })}
                  />
                </View>
            ))}
          </View>

        </>
      ) : null}

      <IotConnectionModal
        visible={showConnectionModal}
        activeSource={activeSource}
        onClose={() => setShowConnectionModal(false)}
        deviceId={deviceId}
        trustedHardwareId={trustedHardwareId}
        localError={localError}
      />
    </ScrollView>
  );
}

const createStyles = (theme, width = 360) => {
  const isMobile = width < 768;
  const isSmall = width < 380;
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: 'transparent',
    },
    content: {
      padding: isMobile ? spacing.md : spacing.lg,
      paddingTop: isMobile ? spacing.md : spacing.lg,
      paddingBottom: isMobile ? 80 : spacing.xxl,
      maxWidth: 1200,
      width: '100%',
      alignSelf: 'center',
    },

    topControlBar: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: spacing.md,
      flexWrap: 'wrap',
      gap: 10,
    },

    sensorSetsContainer: {
      marginBottom: spacing.md,
      borderRadius: borderRadius.lg,
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.border,
      padding: spacing.md,
    },
    sensorSetsHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 10,
    },
    sensorSetsTitleBlock: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    sensorSetsSectionTitle: {
      fontSize: 12,
      fontWeight: '800',
      color: theme.textMuted,
      letterSpacing: 0.8,
    },
    manageSetsBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    manageSetsBtnText: {
      fontSize: 13,
      fontWeight: '700',
      color: theme.primary,
    },
    sensorSetsScroll: {
      flexDirection: 'row',
      gap: 10,
      paddingVertical: 2,
    },
    setCard: {
      minWidth: 170,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: borderRadius.md,
      backgroundColor: theme.surfaceLight,
      borderWidth: 1.5,
      borderColor: theme.border,
      gap: 3,
      ...Platform.select({
        web: {
          cursor: 'pointer',
          transition: 'all 0.16s ease',
        },
      }),
    },
    setCardActive: {
      borderColor: theme.primary,
      backgroundColor: theme.activeTint,
    },
    setCardAlert: {
      borderColor: '#F59E0B',
    },
    setCardTop: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: 6,
    },
    setCardStatusRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    setPulseDot: {
      width: 7,
      height: 7,
      borderRadius: 3.5,
    },
    setZoneText: {
      fontSize: 12,
      fontWeight: '700',
      color: theme.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.4,
    },
    setAlertPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: borderRadius.sm,
    },
    setAlertPillText: {
      fontSize: 12,
      fontWeight: '800',
    },
    setOptimalPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      paddingHorizontal: 5,
      paddingVertical: 1.5,
      borderRadius: borderRadius.sm,
      backgroundColor: theme.adapt('rgba(34, 197, 94, 0.12)', 'rgba(34, 197, 94, 0.1)'),
    },
    setOptimalPillText: {
      fontSize: 12,
      fontWeight: '800',
      color: '#10B981',
      letterSpacing: 0.5,
    },
    setNameText: {
      fontSize: 14,
      fontWeight: '700',
      color: theme.text,
      marginTop: 2,
    },
    setNameTextActive: {
      color: theme.primary,
    },
    setCropText: {
      fontSize: 12,
      color: theme.textSecondary,
    },
    setAlertBanner: {
      marginBottom: spacing.md,
      padding: 14,
      borderRadius: borderRadius.lg,
      backgroundColor: theme.adapt('rgba(239, 68, 68, 0.12)', 'rgba(239, 68, 68, 0.08)'),
      borderWidth: 1,
      borderColor: theme.adapt('rgba(239, 68, 68, 0.35)', 'rgba(239, 68, 68, 0.25)'),
      gap: 10,
    },
    setAlertHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    setAlertTitleWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    setAlertBannerTitle: {
      fontSize: 15,
      fontWeight: '800',
      color: theme.text,
    },
    setAlertAdjustLink: {
      fontSize: 13,
      fontWeight: '700',
      color: theme.primary,
    },
    setAlertList: {
      gap: 6,
    },
    setAlertItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    setAlertBadge: {
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 4,
    },
    badgeCrit: {
      backgroundColor: '#EF4444',
    },
    badgeWarn: {
      backgroundColor: '#F59E0B',
    },
    setAlertBadgeText: {
      fontSize: 12,
      fontWeight: '800',
      color: '#FFFFFF',
    },
    setAlertItemText: {
      fontSize: 13,
      color: theme.text,
      flex: 1,
    },
    topControlLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      flexWrap: 'wrap',
    },
    systemStatusBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: theme.surface,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: borderRadius.full,
      borderWidth: 1,
      borderColor: theme.border,
    },
    statusPulseDot: {
      width: 7,
      height: 7,
      borderRadius: 4,
    },
    statusBadgeText: {
      fontSize: 12,
      fontWeight: '800',
      letterSpacing: 0.8,
      color: theme.text,
    },
    lastSyncText: {
      fontSize: 12,
      color: theme.textMuted,
      fontWeight: '500',
    },
    topControlRight: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      flexWrap: 'wrap',
    },

    syncBtn: {
      width: 44,
      height: 44,
      borderRadius: borderRadius.md,
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.border,
      justifyContent: 'center',
      alignItems: 'center',
      ...shadows.small,
    },
    connectionPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      minHeight: 44,
      backgroundColor: theme.surface,
      borderRadius: borderRadius.md,
      borderWidth: 1,
      borderColor: theme.border,
      ...shadows.small,
    },
    connectionPillText: { ...typography.bodySmall, color: theme.text, fontWeight: '700' },
    loadingLabel: { ...typography.bodySmall, color: theme.textSecondary, width: '100%' },

    kpiRow: {
      flexDirection: 'row',
      gap: 12,
      marginBottom: spacing.xl,
      flexWrap: 'wrap',
    },
    kpiCardWrapper: {
      flex: 1,
      minWidth: isMobile ? '100%' : 200,
    },
    kpiCard: {
      minHeight: 112,
      padding: 16,
      borderRadius: borderRadius.md,
    },
    kpiTop: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 8,
    },
    kpiLabel: {
      fontSize: 12,
      fontWeight: '700',
      color: theme.textSecondary,
      letterSpacing: 0.8,
    },
    kpiBottom: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 8,
    },
    kpiValue: {
      fontSize: 18,
      fontWeight: '800',
      color: theme.text,
      letterSpacing: -0.3,
    },
    kpiSub: {
      fontSize: 12,
      color: theme.textSecondary,
      fontWeight: '600',
    },

    sectionHeader: {
      marginBottom: spacing.md,
      marginTop: spacing.sm,
    },
    sectionTitle: {
      fontSize: 18,
      fontWeight: '700',
      color: theme.text,
      letterSpacing: -0.3,
    },
    sectionSubtitle: {
      fontSize: 13,
      color: theme.textSecondary,
      marginTop: 2,
    },

    cardsGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.md,
      marginBottom: spacing.xl,
    },
    sensorCardWrap: {
      width: isSmall ? '100%' : '48%',
      minWidth: isSmall ? '100%' : 135,
      flexGrow: 1,
    },

    errorCard: {
      backgroundColor: 'rgba(220, 38, 38, 0.08)',
      borderWidth: 1,
      borderColor: 'rgba(220, 38, 38, 0.25)',
      borderRadius: borderRadius.md,
      padding: spacing.md,
      marginBottom: spacing.lg,
    },
    errorHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginBottom: 4,
    },
    errorTitle: {
      fontSize: 14,
      fontWeight: '700',
      color: theme.dangerDark,
    },
    errorText: {
      fontSize: 13,
      color: theme.dangerDark,
      lineHeight: 18,
    },
    errorButton: {
      marginTop: spacing.sm,
      backgroundColor: theme.action,
      paddingVertical: 8,
      paddingHorizontal: 12,
      borderRadius: borderRadius.sm,
      alignSelf: 'flex-start',
    },
    errorButtonText: {
      color: theme.actionText,
      fontWeight: '700',
      fontSize: 13,
    },

    placeholderCard: {
      backgroundColor: theme.surface,
      borderRadius: borderRadius.md,
      padding: spacing.xl,
      marginBottom: spacing.lg,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: theme.border,
      ...shadows.small,
    },
    placeholderTitle: {
      fontSize: 15,
      fontWeight: '700',
      color: theme.text,
      marginBottom: 4,
    },
    placeholderText: {
      fontSize: 13,
      color: theme.textSecondary,
      textAlign: 'center',
      lineHeight: 18,
    },
  });
};
