import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Check, Cloud, HardDrive, Radio, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import useAppStore from '../store/useAppStore';
import { isDeviceTransportAvailable, loadDeviceKey } from '../services/deviceTransport';
import { browserLanError, discoverOwnedLanStatus, localPermissionPrompt } from '../services/ownedLocalWeb';
import { refreshOwnedDevices, useDeviceDirectory } from '../store/deviceDirectory';
import { useThemeColors, borderRadius, buttonLabelAlignment, shadows, spacing, typography } from '../theme/theme';
import type { ConnectionMode } from '../store/slices/sensorSlice';

interface Props {
  activeSource: 'local' | 'cloud' | null;
  switchingTo?: ConnectionMode | null;
  connecting?: boolean;
  localError?: string | null;
  firmwareVersion?: string;
  onConnected: () => void;
  onClose: () => void;
}

const modes = [
  { value: 'auto', label: 'Auto', description: 'Use Direct when available, with Cloud as a backup.', Icon: Radio },
  { value: 'local', label: 'Direct', description: 'Read from the device on the same Wi-Fi.', Icon: HardDrive },
  { value: 'cloud', label: 'Cloud', description: 'Read from the cloud over the internet.', Icon: Cloud },
] as const;

export default function IotConnectionModal({ activeSource, switchingTo, connecting, localError, firmwareVersion, onConnected, onClose }: Props) {
  const theme = useThemeColors();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const accountId = useAppStore(state => state.user?.id);
  const connectionMode = useAppStore(state => state.connectionMode);
  const cloudFallback = useAppStore(state => state.cloudFallback);
  const setConnectionMode = useAppStore(state => state.setConnectionMode);
  const board = useDeviceDirectory(state => state.uid === accountId
    ? state.devices.find(device => device.deviceId === state.activeDeviceId) : undefined);
  const web = Platform.OS === 'web';
  const platformError = web ? browserLanError()
    : isDeviceTransportAvailable() ? null : 'This app build does not support Direct. Update the HyGrow app.';
  const selected = (web && platformError) || cloudFallback ? 'cloud' : connectionMode;
  const olderFirmware = web && !!firmwareVersion && /^(?:[012]\.|3\.[01]\.|3\.2\.[0-5](?:$|\D))/.test(firmwareVersion);
  const [attemptMode, setAttemptMode] = useState<ConnectionMode | null>(null);
  const [error, setError] = useState('');
  const pending = useRef<AbortController | null>(null);
  const switching = attemptMode || switchingTo;
  const label = modes.find(mode => mode.value === (switching || selected))?.label;
  const status = switching ? (switching === 'auto' ? 'Connecting…' : 'Connecting to ' + label + '…')
    : activeSource ? 'Connected via ' + (activeSource === 'local' ? 'Direct' : 'Cloud')
      : connecting ? 'Connecting…' : selected === 'auto' ? 'No live readings' : label + ' unavailable';

  useEffect(() => {
    setAttemptMode(null);
    setError('');
    return () => {
      pending.current?.abort();
      pending.current = null;
    };
  }, [accountId, board?.deviceId, board?.ownershipEpoch]);

  async function selectMode(mode: ConnectionMode) {
    if (mode === 'cloud') {
      pending.current?.abort();
      pending.current = null;
      setAttemptMode(null);
      setError('');
      setConnectionMode(mode);
      return;
    }
    if (!board || !accountId || platformError || olderFirmware || pending.current) return;
    if (!web || activeSource === 'local') {
      setConnectionMode(mode);
      return;
    }
    const attempt = new AbortController();
    pending.current = attempt;
    setAttemptMode(mode);
    setError('');
    if (mode === 'auto') setConnectionMode(mode);
    const isCurrent = () => {
      const directory = useDeviceDirectory.getState();
      return !attempt.signal.aborted && directory.uid === accountId && useAppStore.getState().user?.id === accountId &&
        directory.activeDeviceId === board.deviceId && directory.devices.some(item =>
          item.deviceId === board.deviceId && item.ownershipEpoch === board.ownershipEpoch);
    };
    try {
      let key = await loadDeviceKey(accountId, board.deviceId, board.ownershipEpoch);
      if (!key && isCurrent()) {
        await refreshOwnedDevices(accountId);
        key = await loadDeviceKey(accountId, board.deviceId, board.ownershipEpoch);
      }
      if (!isCurrent()) return;
      if (!key) throw new Error('Connect to the internet to restore local access to this device.');
      const binding = useAppStore.getState().localDevice;
      await discoverOwnedLanStatus(board, key, attempt.signal, { requestPermission: true,
        previousAddress: binding?.deviceId === board.deviceId && binding.ownershipEpoch === board.ownershipEpoch ? binding.ip : undefined,
      });
      if (!isCurrent()) return;
      setConnectionMode(mode);
      onConnected();
    } catch (failure) {
      if (isCurrent()) setError(failure instanceof Error ? failure.message : 'Could not connect to this device.');
    } finally {
      if (pending.current === attempt) {
        pending.current = null;
        setAttemptMode(null);
      }
    }
  }

  const guidance = platformError || (!board ? 'Select a paired device to use Direct.'
    : olderFirmware ? 'This device needs firmware 3.2.6 or later for Web Direct.'
      : web && activeSource !== 'local' && selected !== 'cloud' ? 'HyGrow finds your selected device on Wi-Fi.' : '');
  const connectionError = error || (selected !== 'cloud' && activeSource !== 'local' ? localError : null);
  const enableDirect = web && board && !platformError && !olderFirmware && selected === 'auto' && activeSource !== 'local' &&
    !error && (!localError || localError.includes(localPermissionPrompt));

  return <Modal visible animationType="none" transparent onRequestClose={onClose}>
    <View style={[styles.modalOverlay, { paddingTop: Math.max(spacing.md, insets.top), paddingBottom: Math.max(spacing.md, insets.bottom) }]}>
      <View style={styles.modalContent} accessibilityViewIsModal testID="reading-source-dialog">
        <View style={styles.modalHeader}>
          <View style={styles.headerTitleWrap}>
            <View style={styles.headerIconWrap}><Radio color={theme.primary} size={22} /></View>
            <Text accessibilityRole="header" style={styles.modalTitle}>Reading source</Text>
          </View>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn} accessibilityRole="button" accessibilityLabel="Close device connection">
            <X color={theme.textSecondary} size={20} />
          </TouchableOpacity>
        </View>
        <ScrollView contentContainerStyle={styles.scrollBody}>
          <View style={styles.statusCard}>
            <View style={styles.statusIndicatorRow}>
              {switching || connecting ? <ActivityIndicator size="small" color={theme.primary} />
                : <View style={[styles.statusDot, { backgroundColor: activeSource ? theme.primary : theme.textMuted }]} />}
              <Text accessibilityLiveRegion="polite" style={styles.statusTitle}>{status}</Text>
            </View>
          </View>
          <Text style={styles.sectionTitle}>Connection mode</Text>
          <View style={styles.modesContainer}>
            {modes.map(({ value, label: modeLabel, description, Icon }) => {
              const checked = selected === value;
              const active = !switching && value === activeSource;
              const disabled = value !== 'cloud' && (!board || !!platformError || olderFirmware || !!attemptMode);
              return <TouchableOpacity key={value} accessibilityRole="radio"
                accessibilityState={{ checked, disabled, busy: switching === value }} aria-checked={checked} aria-disabled={disabled}
                style={[styles.modeOption, (checked || active) && styles.modeOptionSelected, disabled && !checked && styles.btnDisabled]}
                onPress={() => { void selectMode(value); }} disabled={disabled} activeOpacity={0.7}>
                <View style={styles.modeIconWrap}><Icon color={checked || active ? theme.primary : theme.textMuted} size={20} /></View>
                <View style={styles.modeCopy}>
                  <Text style={[styles.modeOptionTitle, (checked || active) && styles.modeOptionTitleSelected]}>{modeLabel}</Text>
                  <Text style={styles.modeOptionDesc}>{description}</Text>
                </View>
                {switching === value ? <Text style={[styles.modeStatus, styles.modeOptionTitleSelected]}>Connecting…</Text>
                  : active ? <Text style={[styles.modeStatus, styles.modeOptionTitleSelected]}>Connected</Text>
                    : checked && <Check color={theme.primary} size={18} />}
              </TouchableOpacity>;
            })}
          </View>
          {guidance ? <Text style={styles.inputLabel}>{guidance}</Text> : null}
          {connectionError && !platformError && !olderFirmware && !attemptMode
            ? <Text style={styles.inputLabel} accessibilityLiveRegion="polite">{connectionError.replace(/^Local unavailable: /, '')}</Text> : null}
          {enableDirect && <TouchableOpacity accessibilityRole="button" style={[styles.connectBtn, attemptMode && styles.btnDisabled]}
            disabled={!!attemptMode} onPress={() => { void selectMode('auto'); }}>
            <Text style={styles.connectBtnText}>Enable Direct</Text>
          </TouchableOpacity>}
        </ScrollView>
      </View>
    </View>
  </Modal>;
}

function createStyles(theme: ReturnType<typeof useThemeColors>) {
  return StyleSheet.create({
    modalOverlay: {
      flex: 1,
      backgroundColor: 'rgba(0, 0, 0, 0.65)',
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: spacing.md,
    },
    modalContent: {
      backgroundColor: theme.cardBackground,
      width: '100%',
      maxWidth: 520,
      maxHeight: '96%',
      borderRadius: borderRadius.xl,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: theme.border,
      ...shadows.card,
    },
    modalHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
    },
    headerTitleWrap: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1 },
    headerIconWrap: {
      width: 38, height: 38, borderRadius: borderRadius.md,
      backgroundColor: theme.surfaceMuted, alignItems: 'center', justifyContent: 'center',
    },
    modalTitle: { ...typography.h4, color: theme.text },
    closeBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    scrollBody: { padding: spacing.lg, gap: spacing.sm },
    statusCard: {
      backgroundColor: theme.surfaceMuted, padding: spacing.md, borderRadius: borderRadius.md,
      borderWidth: 1, borderColor: theme.border, marginBottom: spacing.xs,
    },
    statusIndicatorRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    statusDot: { width: 8, height: 8, borderRadius: 4 },
    statusTitle: { ...typography.bodySmall, color: theme.text, fontWeight: '600', flexShrink: 1 },
    sectionTitle: { ...typography.body, color: theme.text, fontWeight: '700', marginTop: spacing.xs },
    modesContainer: { gap: spacing.xs },
    modeOption: {
      flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
      backgroundColor: theme.surface, padding: spacing.md,
      borderRadius: borderRadius.md, borderWidth: 1, borderColor: theme.border,
    },
    modeOptionSelected: { borderColor: theme.primary },
    modeIconWrap: { width: 26, alignItems: 'center' },
    modeCopy: { flex: 1, minWidth: 0 },
    modeOptionTitle: { ...typography.bodySmall, color: theme.text, fontWeight: '600' },
    modeOptionTitleSelected: { color: theme.primary },
    modeOptionDesc: { ...typography.caption, color: theme.textSecondary, marginTop: 3 },
    modeStatus: { ...typography.caption, fontWeight: '600' },
    manualInputCard: { gap: spacing.sm },
    inputLabel: { ...typography.bodySmall, color: theme.textSecondary, lineHeight: 20 },
    connectBtn: {
      minHeight: 44, minWidth: 100, paddingHorizontal: spacing.sm,
      justifyContent: 'center', alignItems: 'center',
      backgroundColor: theme.action, borderRadius: borderRadius.md,
    },
    btnDisabled: { opacity: 0.6 },
    connectBtnText: { ...typography.bodySmall, ...buttonLabelAlignment, color: theme.actionText, fontWeight: '700' },
  });
}
