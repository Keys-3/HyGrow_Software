import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { AlertCircle, Check, Cloud, HardDrive, Radio, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import useAppStore from '../store/useAppStore';
import { isDeviceTransportAvailable, loadDeviceKey, readOwnedStatus } from '../services/deviceTransport';
import { browserLanError, defaultBoardAddress } from '../services/ownedLocalWeb';
import { refreshOwnedDevices, useDeviceDirectory } from '../store/deviceDirectory';
import {
  fetchLocalStatus, getConfiguredLocalAddress, getLocalTransportError, parseLocalStatusUrl, resolveLocalEndpoint,
} from '../services/localIotService';
import { useThemeColors, borderRadius, buttonLabelAlignment, shadows, spacing, typography } from '../theme/theme';
import { resolveMigratedDeviceId } from '../utils/telemetry';
import type { ConnectionMode } from '../store/slices/sensorSlice';

interface IotConnectionModalProps {
  visible: boolean;
  activeSource: 'local' | 'cloud' | null;
  switchingTo?: ConnectionMode | null;
  connecting?: boolean;
  deviceId?: string;
  trustedHardwareId?: string;
  localError?: string | null;
  modesOnly?: boolean;
  managedDevice?: boolean;
  firmwareVersion?: string;
  onClose: () => void;
}

const modes = [
  { value: 'auto', label: 'Auto', description: 'Use Direct when available, with Cloud as a backup.', Icon: Radio },
  { value: 'local', label: 'Direct', description: 'Read from the device on the same Wi-Fi.', Icon: HardDrive },
  { value: 'cloud', label: 'Cloud', description: 'Read from the cloud over the internet.', Icon: Cloud },
] as const;

export default function IotConnectionModal({
  visible, activeSource, switchingTo, connecting, deviceId = '', trustedHardwareId = '', localError, modesOnly = false,
  managedDevice = false, firmwareVersion, onClose,
}: IotConnectionModalProps) {
  const themeColors = useThemeColors();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(themeColors), [themeColors]);
  const connectionMode = useAppStore(state => state.connectionMode);
  const cloudFallback = useAppStore(state => state.cloudFallback);
  const web = Platform.OS === 'web';
  const managedWeb = web && managedDevice;
  const browserIssue = managedWeb ? browserLanError() : null;
  const selectedMode = (web && (!managedWeb || browserIssue)) || cloudFallback ? 'cloud' : connectionMode;
  const switching = switchingTo === selectedMode;
  const sourceName = activeSource === 'local' ? 'Direct' : 'Cloud';
  const modeName = modes.find(mode => mode.value === selectedMode)?.label;
  const status = switching ? selectedMode === 'auto' ? 'Connecting…' : 'Connecting to ' + modeName + '…'
    : activeSource ? 'Connected via ' + sourceName : connecting ? 'Connecting…'
      : selectedMode === 'auto' ? 'No live readings' : modeName + ' unavailable';
  const setConnectionMode = useAppStore(state => state.setConnectionMode);
  const accountId = useAppStore(state => state.user?.id);
  const selectedBoard = useDeviceDirectory(state => state.uid === accountId
    ? state.devices.find(device => device.deviceId === (deviceId || state.activeDeviceId)) : undefined);
  const setLocalDevice = useAppStore(state => state.setLocalDevice);
  const protocol = globalThis.location?.protocol;
  const platformError = managedDevice ? web ? browserIssue
    : isDeviceTransportAvailable() ? null : 'This app build does not support device setup. Update the HyGrow app.'
    : getLocalTransportError(Platform.OS, protocol);
  const [inputIp, setInputIp] = useState('');
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [desiredMode, setDesiredMode] = useState<'auto' | 'local'>('local');
  const pending = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!visible || (modesOnly && !managedWeb)) return;
    const binding = useAppStore.getState().localDevice;
    const target = selectedBoard?.deviceId || deviceId;
    const address = binding && resolveMigratedDeviceId(binding.deviceId) === target && binding.hardwareId
      ? binding.ip
      : getConfiguredLocalAddress(target) || (managedWeb ? defaultBoardAddress(target) : '');
    try {
      setInputIp(address ? parseLocalStatusUrl(address).host : '');
    } catch {
      setInputIp('');
    }
  }, [accountId, deviceId, managedWeb, modesOnly, selectedBoard?.deviceId, selectedBoard?.ownershipEpoch, visible]);

  useEffect(() => {
    setIsTesting(false);
    setTestResult(null);
    return () => {
      pending.current?.abort();
      pending.current = null;
    };
  }, [accountId, deviceId, selectedBoard?.deviceId, selectedBoard?.ownershipEpoch, trustedHardwareId, visible, connectionMode]);

  const restricted = platformError || (connectionMode === 'cloud'
    ? 'Choose Auto or Direct to test a Wi-Fi address.'
    : !deviceId
      ? 'Select a device in Settings before connecting over Wi-Fi.'
      : !trustedHardwareId
        ? 'Use Auto with internet access to verify this device first.'
        : null);

  function close() {
    pending.current?.abort();
    onClose();
  }

  function selectMode(mode: ConnectionMode) {
    if (managedWeb && mode !== 'cloud' && !platformError) {
      setDesiredMode(mode);
      void connectWeb(mode);
    } else if ((!web || managedWeb) && !(mode === 'local' && platformError)) {
      if (mode === 'cloud') pending.current?.abort();
      if (mode !== connectionMode || cloudFallback) setConnectionMode(mode);
    }
  }

  async function connectWeb(mode: 'auto' | 'local') {
    if (!selectedBoard || !accountId || platformError || !inputIp.trim() || pending.current) return;
    const board = selectedBoard;
    const attempt = new AbortController();
    pending.current = attempt;
    setIsTesting(true);
    setTestResult(null);
    const isCurrent = () => {
      const directory = useDeviceDirectory.getState();
      return !attempt.signal.aborted && directory.uid === accountId && useAppStore.getState().user?.id === accountId &&
        directory.activeDeviceId === board.deviceId && directory.devices.some(device =>
          device.deviceId === board.deviceId && device.ownershipEpoch === board.ownershipEpoch);
    };
    try {
      const address = parseLocalStatusUrl(inputIp).host;
      let key = await loadDeviceKey(accountId, board.deviceId, board.ownershipEpoch);
      if (!key) {
        await refreshOwnedDevices(accountId);
        key = await loadDeviceKey(accountId, board.deviceId, board.ownershipEpoch);
      }
      if (!isCurrent()) return;
      if (!key) throw new Error('Connect to the internet to restore access to this paired board.');
      const status = await readOwnedStatus(board.deviceId, board.ownershipEpoch, key, address, attempt.signal, 25000) as { hardwareId?: string };
      if (!isCurrent()) return;
      if (board.hardwareId && status.hardwareId !== board.hardwareId) throw new Error('This address belongs to a different device.');
      setLocalDevice({ ip: address, deviceId: board.deviceId, ownershipEpoch: board.ownershipEpoch,
        hardwareId: status.hardwareId || board.hardwareId, lastSeen: new Date().toISOString(), isReachable: true });
      setConnectionMode(mode);
      setTestResult({ success: true, message: 'Connected to ' + board.name + '.' });
    } catch (error) {
      if (isCurrent()) setTestResult({ success: false, message: error instanceof Error ? error.message : 'Could not connect to the board.' });
    } finally {
      if (pending.current === attempt) { pending.current = null; setIsTesting(false); }
    }
  }

  async function testAddress() {
    if (restricted || !accountId || pending.current) return;

    const attempt = new AbortController();
    pending.current = attempt;
    setIsTesting(true);
    setTestResult(null);
    try {
      const endpoint = resolveLocalEndpoint(inputIp, Platform.OS, protocol);
      const { snapshot, latencyMs } = await fetchLocalStatus(endpoint.href, deviceId, trustedHardwareId, attempt.signal);
      if (attempt.signal.aborted || useAppStore.getState().user?.id !== accountId ||
          useAppStore.getState().connectionMode === 'cloud') return;
      setLocalDevice({
        ip: endpoint.host,
        deviceId: snapshot.deviceId,
        hardwareId: snapshot.hardwareId,
        lastSeen: new Date(snapshot.receivedAt).toISOString(),
        isReachable: true,
        latencyMs,
      });
      setTestResult({ success: true, message: 'Verified the selected device at ' + endpoint.host + '.' });
    } catch (error) {
      if (!attempt.signal.aborted) setTestResult({
        success: false,
        message: error instanceof Error ? error.message : 'The device could not be reached.',
      });
    } finally {
      if (pending.current === attempt) {
        pending.current = null;
        setIsTesting(false);
      }
    }
  }

  return (
    <Modal visible={visible} animationType="none" transparent onRequestClose={close}>
      <View style={[styles.modalOverlay, {
        paddingTop: Math.max(spacing.md, insets.top),
        paddingBottom: Math.max(spacing.md, insets.bottom),
      }]}>
        <View style={styles.modalContent} accessibilityViewIsModal>
          <View style={styles.modalHeader}>
            <View style={styles.headerTitleWrap}>
              <View style={styles.headerIconWrap}>
                <Radio color={themeColors.primary} size={22} />
              </View>
              <Text accessibilityRole="header" style={styles.modalTitle}>{modesOnly ? 'Reading source' : 'Device connection'}</Text>
            </View>
            <TouchableOpacity onPress={close} style={styles.closeBtn} accessibilityRole="button" accessibilityLabel="Close device connection">
              <X color={themeColors.textSecondary} size={20} />
            </TouchableOpacity>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollBody}>
            <View style={styles.statusCard}>
              <View style={styles.statusIndicatorRow}>
                {switching || connecting ? <ActivityIndicator size="small" color={themeColors.primary} />
                  : <View style={[styles.statusDot, { backgroundColor: activeSource ? themeColors.primary : themeColors.textMuted }]} />}
                <Text accessibilityLiveRegion="polite" style={styles.statusTitle}>{status}</Text>
              </View>
            </View>

            <Text style={styles.sectionTitle}>Connection mode</Text>
            <View style={styles.modesContainer}>
              {modes.map(({ value, label, description, Icon }) => {
                const selected = selectedMode === value;
                const pendingMode = selected && (switching || connecting);
                const active = !switching && value === activeSource;
                const unavailable = value !== 'cloud' && (managedWeb ? Boolean(platformError || !selectedBoard) : value === 'local' && !!platformError);
                const disabled = (web && !managedWeb) || unavailable;
                return (
                  <TouchableOpacity
                    key={value}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected, selected, disabled, busy: pendingMode }}
                    aria-checked={selected}
                    aria-disabled={disabled}
                    style={[styles.modeOption, (selected || active) && styles.modeOptionSelected, disabled && !selected && styles.btnDisabled]}
                    onPress={() => selectMode(value)}
                    disabled={disabled}
                    activeOpacity={0.7}
                  >
                    <View style={styles.modeIconWrap}>
                      <Icon color={selected || active ? themeColors.primary : themeColors.textMuted} size={20} />
                    </View>
                    <View style={styles.modeCopy}>
                      <Text style={[styles.modeOptionTitle, (selected || active) && styles.modeOptionTitleSelected]}>{label}</Text>
                      <Text style={styles.modeOptionDesc}>{description}</Text>
                    </View>
                    {pendingMode ? <Text style={[styles.modeStatus, styles.modeOptionTitleSelected]}>Connecting…</Text>
                      : active ? <Text style={[styles.modeStatus, styles.modeOptionTitleSelected]}>Connected</Text>
                        : selected && <Check color={themeColors.primary} size={18} />}
                  </TouchableOpacity>
                );
              })}
            </View>

            {modesOnly && web && !managedWeb && <Text style={styles.inputLabel}>Direct on the web is available for paired devices.</Text>}
            {managedWeb && (platformError ? <Text style={styles.inputLabel} accessibilityLiveRegion="polite">{platformError}</Text>
              : selectedBoard ? <>
                <Text style={styles.sectionTitle}>Board address</Text>
                <View style={styles.manualInputCard}>
                  <Text style={styles.inputLabel}>Use the same Wi-Fi as the board. Allow Local Network Access if your browser asks.</Text>
                  {firmwareVersion && /^(?:[012]\.|3\.[01]\.|3\.2\.[0-5](?:$|\D))/.test(firmwareVersion) &&
                    <Text style={styles.inputLabel}>This board reported firmware {firmwareVersion}. Web Direct requires firmware 3.2.6 or later.</Text>}
                  <View style={styles.inputRow}>
                    <TextInput accessibilityLabel="Board address" style={styles.textInput} value={inputIp} onChangeText={setInputIp}
                      placeholder="Board IP or .local address" placeholderTextColor={themeColors.textMuted} maxLength={100}
                      autoCapitalize="none" autoCorrect={false} editable={!isTesting} onSubmitEditing={() => connectWeb(desiredMode)} />
                    <TouchableOpacity accessibilityRole="button" accessibilityState={{ busy: isTesting }}
                      style={[styles.connectBtn, (isTesting || !inputIp.trim()) && styles.btnDisabled]} disabled={isTesting || !inputIp.trim()}
                      onPress={() => connectWeb(desiredMode)}>
                      {isTesting ? <ActivityIndicator size="small" color={themeColors.actionText} /> : <Text style={styles.connectBtnText}>Connect</Text>}
                    </TouchableOpacity>
                  </View>
                  <Text style={styles.inputLabel}>If the name does not resolve, enter the board IP shown in your router.</Text>
                </View>
                {(testResult || (localError && selectedMode !== 'cloud')) && <Text accessibilityLiveRegion="polite" style={styles.inputLabel}>
                  {testResult?.message || localError}
                </Text>}
              </> : <Text style={styles.inputLabel}>Select a paired board to use Direct.</Text>)}
            {modesOnly && !web && (platformError || (!switching && selectedMode === 'local' && activeSource !== 'local' && localError))
              ? <Text accessibilityLiveRegion="polite" style={styles.inputLabel}>{platformError || localError}</Text> : null}
            {!modesOnly && !managedWeb && <><Text style={styles.sectionTitle}>Device address</Text>
            <View style={styles.manualInputCard}>
              {restricted ? <Text style={styles.inputLabel}>{restricted}</Text> : (
                <>
                  <Text style={styles.inputLabel}>Enter the address shown in Device Doctor.</Text>
                  <View style={styles.inputRow}>
                    <TextInput
                      accessibilityLabel="Device address"
                      style={styles.textInput}
                      placeholder="192.168.1.100"
                      placeholderTextColor={themeColors.textMuted}
                      value={inputIp}
                      onChangeText={setInputIp}
                      autoCapitalize="none"
                      autoCorrect={false}
                      maxLength={100}
                      editable={!isTesting}
                      onSubmitEditing={testAddress}
                    />
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityState={{ busy: isTesting }}
                      style={[styles.connectBtn, (isTesting || !inputIp.trim()) && styles.btnDisabled]}
                      onPress={testAddress}
                      disabled={isTesting || !inputIp.trim()}
                    >
                      {isTesting
                        ? <ActivityIndicator size="small" color={themeColors.actionText} />
                        : <Text style={styles.connectBtnText}>Test address</Text>}
                    </TouchableOpacity>
                  </View>
                </>
              )}
            </View>
            {testResult ? (
              <View style={[styles.resultBox, testResult.success ? styles.resultBoxSuccess : styles.resultBoxError]}>
                {testResult.success ? <Check size={16} color={themeColors.primary} /> : <AlertCircle size={16} color={themeColors.dangerDark} />}
                <Text accessibilityLiveRegion="polite" style={[styles.resultText, { color: testResult.success ? themeColors.text : themeColors.dangerDark }]}>
                  {testResult.message}
                </Text>
              </View>
            ) : !restricted && localError ? (
              <Text accessibilityLiveRegion="polite" style={styles.inputLabel}>{localError}</Text>
            ) : null}</>}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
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
    inputRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center', flexWrap: 'wrap' },
    textInput: {
      flexGrow: 1, minWidth: 130, minHeight: 44, backgroundColor: theme.surface,
      color: theme.text, borderColor: theme.border, borderWidth: 1,
      borderRadius: borderRadius.md, paddingHorizontal: spacing.sm, ...typography.body,
    },
    connectBtn: {
      minHeight: 44, minWidth: 100, paddingHorizontal: spacing.sm,
      justifyContent: 'center', alignItems: 'center',
      backgroundColor: theme.action, borderRadius: borderRadius.md,
    },
    btnDisabled: { opacity: 0.6 },
    connectBtnText: { ...typography.bodySmall, ...buttonLabelAlignment, color: theme.actionText, fontWeight: '700' },
    resultBox: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderRadius: borderRadius.md, padding: spacing.sm },
    resultBoxSuccess: { backgroundColor: theme.surfaceMuted },
    resultBoxError: { backgroundColor: theme.surfaceMuted, borderColor: theme.dangerDark, borderWidth: 1 },
    resultText: { ...typography.bodySmall, flex: 1, lineHeight: 20 },
  });
}
