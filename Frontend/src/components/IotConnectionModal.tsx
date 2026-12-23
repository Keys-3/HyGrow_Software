import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Bluetooth, Check, Cloud, Radio, Wifi, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BluetoothModeControl } from './BluetoothModeControl';
import { disconnectBluetooth, stopBluetooth, useBluetoothMode } from '../store/bluetoothMode';
import useAppStore from '../store/useAppStore';
import { isDeviceTransportAvailable, loadDeviceKey } from '../services/deviceTransport';
import { browserLanError, discoverOwnedLanStatus, localPermissionPrompt } from '../services/ownedLocalWeb';
import { refreshOwnedDevices, useDeviceDirectory } from '../store/deviceDirectory';
import { useThemeColors, borderRadius, buttonLabelAlignment, shadows, spacing, typography } from '../theme/theme';
import type { ConnectionMode } from '../store/slices/sensorSlice';

interface Props {
  activeSource: 'local' | 'cloud' | 'bluetooth' | null;
  allowBluetooth?: boolean;
  bluetooth?: ReturnType<typeof useBluetoothMode.getState> | null;
  saved?: boolean;
  switchingTo?: ConnectionMode | null;
  connecting?: boolean;
  localError?: string | null;
  firmwareVersion?: string;
  onConnected: () => void;
  onClose: () => void;
}

const modes = [
  { value: 'auto', label: 'Auto', description: 'Prefer Direct and switch to Cloud when needed.', Icon: Radio },
  { value: 'local', label: 'Direct', description: 'Connect on the same Wi-Fi, even without internet.', Icon: Wifi },
  { value: 'cloud', label: 'Cloud', description: 'Read over the internet from anywhere.', Icon: Cloud },
] as const;

function connectionHelp(message?: string | null) {
  if (!message) return '';
  if (/schema|invalid telemetry|invalid payload/i.test(message)) {
    return 'The board sent readings this app can’t use. Try Cloud or check for a firmware update in Manage devices.';
  }
  if (/couldn.t find|not found|unreachable|unavailable on this network|failed to fetch/i.test(message)) {
    return 'Check that the board is powered on and using the same Wi-Fi as this device.';
  }
  return message.replace(/^Local unavailable: /, '');
}

export default function IotConnectionModal({ activeSource, switchingTo, connecting, localError, firmwareVersion,
  allowBluetooth = true, bluetooth, saved, onConnected, onClose }: Props) {
  const theme = useThemeColors();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const accountId = useAppStore(state => state.user?.id);
  const farmer = useAppStore(state => state.user?.role === 'farmer');
  const connectionMode = useAppStore(state => state.connectionMode);
  const setConnectionMode = useAppStore(state => state.setConnectionMode);
  const board = useDeviceDirectory(state => state.uid === accountId
    ? state.devices.find(device => device.deviceId === state.activeDeviceId) : undefined);
  const web = Platform.OS === 'web';
  const platformError = web ? browserLanError()
    : isDeviceTransportAvailable() ? null : 'This app build does not support Direct. Update the HyGrow app.';
  const [showBluetooth, setShowBluetooth] = useState(false);
  const canUseBluetooth = allowBluetooth && farmer && !!board && !!accountId && !!bluetooth;
  const scoped = canUseBluetooth && bluetooth.uid === accountId && bluetooth.deviceId === board.deviceId &&
    bluetooth.ownershipEpoch === board.ownershipEpoch ? bluetooth : null;
  const connected = scoped?.phase === 'connected';
  const bluetoothAvailable = isDeviceTransportAvailable();
  const stopping = scoped?.phase === 'stopping';
  const setup = canUseBluetooth && !connected && !stopping && showBluetooth;
  const selected = web && platformError ? 'cloud' : connectionMode;
  const olderFirmware = web && !!firmwareVersion && /^(?:[012]\.|3\.[01]\.|3\.2\.[0-5](?:$|\D))/.test(firmwareVersion);
  const [attemptMode, setAttemptMode] = useState<ConnectionMode | null>(null);
  const [error, setError] = useState('');
  const pending = useRef<AbortController | null>(null);
  const switching = attemptMode || switchingTo;
  const label = modes.find(mode => mode.value === (switching || selected))?.label;
  const status = stopping ? 'Ending pairing…'
    : connected ? activeSource === 'bluetooth' ? 'Connected via Bluetooth' : 'Pairing mode · Waiting for fresh readings'
      : switching ? (switching === 'auto' ? 'Connecting…' : 'Connecting to ' + label + '…')
        : activeSource === 'local' ? 'Connected via Direct' : activeSource === 'cloud' ? 'Connected via Cloud'
          : connecting ? 'Connecting…' : 'No connection';

  useEffect(() => { if (connected) setShowBluetooth(false); }, [connected]);

  useEffect(() => {
    if (!canUseBluetooth) return;
    return () => {
      const link = useBluetoothMode.getState();
      if (link.uid !== accountId || link.deviceId !== board.deviceId || link.ownershipEpoch !== board.ownershipEpoch) return;
      // Closing the picker cancels discovery but keeps a verified connection available on the dashboard.
      if (link.phase !== 'connected' && link.phase !== 'stopping') disconnectBluetooth();
    };
  }, [canUseBluetooth, accountId, board?.deviceId, board?.ownershipEpoch]);

  useEffect(() => {
    setAttemptMode(null);
    setShowBluetooth(false);
    setError('');
    return () => {
      pending.current?.abort();
      pending.current = null;
    };
  }, [accountId, board?.deviceId, board?.ownershipEpoch]);

  async function selectMode(mode: ConnectionMode) {
    if (stopping || (mode !== 'cloud' && (!board || !accountId || platformError || olderFirmware || pending.current))) return;
    if (connected) void stopBluetooth();
    else if (scoped) disconnectBluetooth();
    if (mode === 'cloud') {
      pending.current?.abort();
      pending.current = null;
      setAttemptMode(null);
      setError('');
      setConnectionMode(mode);
      if (selected === mode) onConnected();
      return;
    }
    if (!board || !accountId) return;
    if (!web || activeSource === 'local') {
      setConnectionMode(mode);
      if (selected === mode) onConnected();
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
    : olderFirmware ? 'Update the board firmware to use Direct in a browser.' : '');
  const connectionError = error || (selected !== 'cloud' && !activeSource ? localError : null);
  const enableDirect = web && board && !platformError && !olderFirmware && selected === 'auto' && activeSource !== 'local' &&
    !error && localError?.includes(localPermissionPrompt);
  const recovery = !connected && !stopping && !switching && !connecting && (!activeSource || !!error || enableDirect);
  const help = !recovery ? guidance : guidance || (enableDirect ? 'Allow local network access to use Direct.'
    : connectionHelp(connectionError) || (selected === 'cloud' ? 'Check your internet connection and the board’s Wi-Fi.'
      : 'Check the board’s power and Wi-Fi. If you moved it, start pairing below.'));

  return <Modal visible animationType="none" transparent onRequestClose={onClose}>
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[styles.modalOverlay, { paddingTop: Math.max(spacing.md, insets.top), paddingBottom: Math.max(spacing.md, insets.bottom) }]}>
      <View style={styles.modalContent} accessibilityViewIsModal testID="reading-source-dialog">
        <View style={styles.modalHeader}>
          <View style={styles.headerTitleWrap}>
            <Text accessibilityRole="header" style={styles.modalTitle}>{setup ? 'Pairing mode' : 'Connection'}</Text>
            {board && <Text numberOfLines={1} style={styles.boardName}>{board.name}</Text>}
          </View>
          <Pressable onPress={onClose} style={styles.closeBtn} accessibilityRole="button" accessibilityLabel="Close device connection">
            <X color={theme.textSecondary} size={20} />
          </Pressable>
        </View>
        <ScrollView key={setup ? 'setup' : 'sources'} contentContainerStyle={styles.scrollBody} keyboardShouldPersistTaps="handled">
          {setup ? <BluetoothModeControl key={board.deviceId + ':' + board.ownershipEpoch}
            state={scoped} name={board.name} onCancel={() => {
              if (scoped) disconnectBluetooth();
              setShowBluetooth(false);
            }} /> : <>
            <View style={styles.summary}>
              <View style={styles.statusIndicatorRow}>
                {stopping || (!connected && (switching || connecting)) ? <ActivityIndicator size="small" color={theme.accent} />
                  : <View style={[styles.statusDot, { backgroundColor: connected ? theme.info : activeSource ? theme.success : theme.warning }]} />}
                <Text accessibilityLiveRegion="polite" style={styles.statusTitle}>{status}</Text>
                {!activeSource && saved && !switching && !connecting && <Text style={styles.saved}>· Saved readings</Text>}
              </View>
              {!!help && !connected && <Text style={styles.inputLabel} accessibilityLiveRegion="polite">{help}</Text>}
              {recovery && !!board && <Pressable accessibilityRole="button" style={styles.retry}
                onPress={() => { void selectMode(enableDirect ? 'auto' : selected); }}>
                <Text style={styles.retryLabel}>{enableDirect ? 'Enable Direct' : 'Try again'}</Text>
              </Pressable>}
            </View>
            <Text style={styles.sectionTitle}>{connected ? 'Switch from Bluetooth' : 'Connection preference'}</Text>
            <View style={styles.modesContainer} accessibilityRole="radiogroup">
              {modes.map(({ value, label: modeLabel, description, Icon }) => {
                const checked = !connected && !stopping && selected === value;
                const disabled = stopping || (value !== 'cloud' && (!board || !!platformError || olderFirmware || !!attemptMode));
                return <Pressable key={value} accessibilityRole="radio"
                  accessibilityState={{ checked, disabled, busy: switching === value }} aria-checked={checked} aria-disabled={disabled}
                  style={[styles.modeOption, value !== 'auto' && styles.divider, disabled && !checked && styles.btnDisabled]}
                  onPress={() => { void selectMode(value); }} disabled={disabled}>
                  <View style={styles.modeIconWrap}><Icon color={checked ? theme.accent : theme.textSecondary} size={20} /></View>
                  <View style={styles.modeCopy}>
                    <Text style={[styles.modeOptionTitle, checked && styles.modeOptionTitleSelected]}>{modeLabel}</Text>
                    <Text style={styles.modeOptionDesc}>{description}</Text>
                  </View>
                  {switching === value ? <ActivityIndicator size="small" color={theme.accent} />
                    : <View style={[styles.radio, checked && styles.radioChecked]}>{checked && <Check color={theme.actionText} size={14} strokeWidth={3} />}</View>}
                </Pressable>;
              })}
            </View>
            {canUseBluetooth && <Pressable accessibilityRole="button"
                testID="bluetooth-mode-toggle" accessibilityLabel={connected ? 'End pairing and turn off Bluetooth' : 'Start pairing with Bluetooth'}
                accessibilityState={{ disabled: stopping || !bluetoothAvailable, busy: stopping }}
                style={[styles.modeOption, styles.pairingOption, connected && { borderColor: theme.info }]} disabled={stopping || !bluetoothAvailable}
                onPress={() => {
                  if (connected) { void stopBluetooth(); return; }
                  pending.current?.abort();
                  pending.current = null;
                  setAttemptMode(null);
                  setError('');
                  setShowBluetooth(true);
                }}>
                <View style={styles.modeIconWrap}><Bluetooth color={theme.info} size={21} /></View>
                <View style={styles.modeCopy}>
                  <View style={styles.pairingHeading}>
                    <Text style={styles.modeOptionTitle}>Bluetooth</Text>
                    <Text style={styles.pairingLabel}>Pairing mode</Text>
                  </View>
                  <Text style={styles.modeOptionDesc}>{connected
                    ? 'Readings stay live until Wi-Fi connects or you end pairing.'
                    : bluetoothAvailable ? 'Keep reading sensors while you set up Wi-Fi.'
                      : 'Use the mobile app or a browser with Bluetooth support.'}</Text>
                </View>
                {bluetoothAvailable && <Text style={[styles.modeStatus, { color: theme.info }]}>{stopping ? 'Ending…' : connected ? 'End pairing' : 'Start'}</Text>}
              </Pressable>}
            {scoped?.error ? <Text style={[styles.inputLabel, { color: theme.danger }]} accessibilityRole="alert">{scoped.error}</Text> : null}
          </>}
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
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
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
    },
    headerTitleWrap: { flex: 1, minWidth: 0, gap: 2, paddingVertical: 4 },
    modalTitle: { ...typography.h3, color: theme.text, letterSpacing: -0.4 },
    boardName: { fontSize: 13, color: theme.textSecondary },
    closeBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    scrollBody: { padding: spacing.md, gap: spacing.sm },
    summary: { gap: 6 },
    statusIndicatorRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
    statusDot: { width: 8, height: 8, borderRadius: 4 },
    statusTitle: { color: theme.text, fontWeight: '700', fontSize: 16, lineHeight: 22, flexShrink: 1 },
    saved: { fontSize: 13, color: theme.textSecondary },
    sectionTitle: { ...typography.bodySmall, color: theme.textSecondary, fontWeight: '600', marginTop: 4 },
    modesContainer: { paddingHorizontal: 12, borderRadius: borderRadius.lg, backgroundColor: theme.surfaceMuted },
    divider: { borderTopWidth: 1, borderTopColor: theme.border },
    radio: { width: 20, height: 20, alignItems: 'center', justifyContent: 'center', borderRadius: 10,
      borderWidth: 1, borderColor: theme.borderStrong },
    radioChecked: { backgroundColor: theme.action, borderColor: theme.action },
    pairingOption: { marginTop: 4, borderRadius: borderRadius.lg, paddingHorizontal: 12, borderWidth: 1, borderColor: theme.borderStrong },
    pairingHeading: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
    pairingLabel: { color: theme.info, fontSize: 11, lineHeight: 16, fontWeight: '700', borderWidth: 1,
      borderColor: theme.info, borderRadius: borderRadius.sm, paddingHorizontal: 6, paddingVertical: 1 },
    modeOption: {
      flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
      paddingVertical: 13, minHeight: 60,
    },
    modeIconWrap: { width: 26, alignItems: 'center' },
    modeCopy: { flex: 1, minWidth: 0 },
    modeOptionTitle: { fontSize: 15, lineHeight: 20, color: theme.text, fontWeight: '700' },
    modeOptionTitleSelected: { color: theme.accent },
    modeOptionDesc: { fontSize: 13, lineHeight: 18, color: theme.textSecondary, marginTop: 2 },
    modeStatus: { fontSize: 14, maxWidth: '29%', fontWeight: '700', textAlign: 'right' },
    inputLabel: { fontSize: 14, color: theme.textSecondary, lineHeight: 20 },
    retry: { minHeight: 44, minWidth: 80, justifyContent: 'center', alignSelf: 'flex-start' },
    retryLabel: { ...buttonLabelAlignment, color: theme.accent, fontSize: 14, fontWeight: '700' },
    btnDisabled: { opacity: 0.6 },
  });
}
