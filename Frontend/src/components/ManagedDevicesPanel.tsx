import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, KeyboardAvoidingView, Linking, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { Bluetooth, ChevronDown, ChevronRight, ChevronUp, Cpu, Eye, EyeOff, Plus, Wifi, X } from 'lucide-react-native';
import { PressableScale } from './PressableScale';
import { borderRadius, spacing, typography, useThemeColors } from '../theme/theme';
import {
  cancelPairing, changeDoctorPassword, configureWifi, getConnectedWifiSsid, identifyPairingDevice, isDeviceTransportAvailable,
  isWebDoctorAvailable, listPairingDevices, listWifiNetworks, loadDeviceKey, readPairingInfo, readWebDoctorUrl,
  recoverWifi, type PairingDevice,
} from '../services/deviceTransport';
import { beginDeviceClaim, releaseOwnedDevice, renameOwnedDevice, type OwnedDevice } from '../services/ownedDevices';
import { managedSetId, refreshOwnedDevices, selectManagedDevice, useDeviceDirectory } from '../store/deviceDirectory';
import useAppStore from '../store/useAppStore';
import useSensorData from '../hooks/useSensorData';
import { useOwnedDevicePresence } from '../hooks/useOwnedDevicePresence';

const defaultDoctorPassword = 'hygrowadmin';
type DeviceTarget = Pick<OwnedDevice, 'deviceId' | 'name'>;
type TargetedSetup = { device: DeviceTarget; action: 'wifi' | 'password' };
type SetupDialog = 'network' | 'manual' | 'doctor';

export function ManagedDevicesPanel({ onOpenCrop, onOpenThresholds, onStartSetup }: {
  onOpenCrop?: (deviceId: string) => void;
  onOpenThresholds?: (deviceId: string) => void;
  onStartSetup?: () => void;
}) {
  const theme = useThemeColors();
  const styles = createStyles(theme);
  const { width } = useWindowDimensions();
  const { uid, devices, loading, confirmed, error: listError } = useDeviceDirectory();
  const direct = useAppStore(state => state.connectionMode === 'local') && Platform.OS !== 'web';
  const reportStatus = useOwnedDevicePresence(uid, !direct && devices.length > 0);
  const [nearby, setNearby] = useState<PairingDevice[] | null>(null);
  const [pairing, setPairing] = useState<PairingDevice | null>(null);
  const [networks, setNetworks] = useState<string[]>([]);
  const [connectedSsid, setConnectedSsid] = useState<string | null>(null);
  const [dialog, setDialog] = useState<SetupDialog | null>(null);
  const [ssid, setSsid] = useState('');
  const [password, setPassword] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [setup, setSetup] = useState<TargetedSetup | null>(null);
  const [passwordPrompt, setPasswordPrompt] = useState<(DeviceTarget & { ownerUid: string | null }) | null>(null);
  const [editing, setEditing] = useState<OwnedDevice | null>(null);
  const [name, setName] = useState('');
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const alive = useRef(false);
  const working = useRef(false);
  const canPair = isDeviceTransportAvailable();
  const canOpenWebDoctor = isWebDoctorAvailable();
  const changeFor = setup?.action === 'password' ? setup.device : null;
  const pairingActive = nearby !== null || pairing !== null;
  const checkingDevices = !devices.length && (loading || (!confirmed && !listError));
  const wifiOptions = networks.length ? networks : connectedSsid ? [connectedSsid] : [];
  const readyToSubmit = Boolean(adminPassword && (changeFor ? newAdminPassword.length >= 8 : ssid.trim()));

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; cancelPairing(); };
  }, []);

  function stopPairing() {
    cancelPairing();
    setNearby(null);
    setPairing(null);
    setSetup(null);
    clearDialog();
    setNetworks([]);
    setConnectedSsid(null);
  }

  function clearDialog() {
    setDialog(null);
    setPassword('');
    setAdminPassword('');
    setNewAdminPassword('');
    setSsid('');
    setError('');
  }

  async function work(action: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError('');
    setFeedback('');
    try {
      await action();
    } catch (error) {
      if (alive.current) setError(error instanceof Error ? error.message : 'The device action could not finish.');
    } finally {
      working.current = false;
      if (alive.current) setBusy(false);
    }
  }

  function scan(target: TargetedSetup | null = null) {
    return work(async () => {
      setEditing(null);
      stopPairing();
      setSetup(target);
      setNearby([]);
      onStartSetup?.();
      const found = await listPairingDevices();
      if (alive.current) setNearby(found);
    });
  }

  function choose(device: PairingDevice) {
    return work(async () => {
      if (setup) {
        const proof = await readPairingInfo(device.id);
        if (proof.deviceId !== setup.device.deviceId) {
          throw new Error('Select the Bluetooth entry for ' + setup.device.name + '.');
        }
      }
      setPairing(device);
      await identifyPairingDevice(device.id).catch(() => {});
      if (!alive.current) return;
      if (changeFor) {
        setDialog('doctor');
        return;
      }
      const available = await listWifiNetworks(device.id).catch((): string[] => []);
      const connected = await getConnectedWifiSsid().catch(() => null);
      if (!alive.current) return;
      setNetworks(available);
      setConnectedSsid(connected);
    });
  }

  function selectNetwork(network?: string) {
    clearDialog();
    setSsid(network ?? '');
    setDialog(network === undefined ? 'manual' : 'network');
  }

  function dismissDialog() {
    if (working.current) return;
    if (changeFor) stopPairing();
    else clearDialog();
  }

  function pair() {
    if (!pairing || !readyToSubmit) return;
    Keyboard.dismiss();
    return work(async () => {
      const proof = await readPairingInfo(pairing.id);
      if (setup && proof.deviceId !== setup.device.deviceId) {
        throw new Error('Select the Bluetooth entry for ' + setup.device.name + '.');
      }
      const owned = devices.find(device => device.deviceId === proof.deviceId && device.ownershipEpoch === proof.ownershipEpoch);
      const key = uid && owned ? await loadDeviceKey(uid, owned.deviceId, owned.ownershipEpoch).catch(() => null) : null;
      const usedDefaultPassword = !changeFor && !owned && adminPassword === defaultDoctorPassword;
      try {
        if (changeFor) {
          if (!owned || changeFor.deviceId !== proof.deviceId) throw new Error('Select the Bluetooth entry for ' + changeFor.name + '.');
          if (!key) throw new Error('Connect to the internet once to restore access to this board.');
          if (newAdminPassword === defaultDoctorPassword) throw new Error('Choose a password different from the default.');
          await changeDoctorPassword(pairing.id, key, owned.ownershipEpoch, proof.challenge, adminPassword, newAdminPassword);
        } else if (owned) {
          if (!key) throw new Error('Connect to the internet once to restore access to this board.');
          await recoverWifi(pairing.id, key, owned.ownershipEpoch, proof.challenge, ssid, password, adminPassword);
        } else {
          if (setup?.action === 'wifi') throw new Error('This board’s pairing changed. Use Add device to pair it again.');
          const { deviceId, resetCounter, challenge, proof: signature } = proof;
          const claim = await beginDeviceClaim({ deviceId, resetCounter, challenge, proof: signature });
          await configureWifi(pairing.id, claim.pairingKey, claim.sealed, ssid, password, adminPassword);
        }
      } finally {
        if (alive.current) { setPassword(''); setAdminPassword(''); setNewAdminPassword(''); }
      }
      if (!alive.current) return;
      stopPairing();
      if (usedDefaultPassword) setPasswordPrompt({ deviceId: proof.deviceId, name: pairing.name, ownerUid: uid });
      if (changeFor) setPasswordPrompt(prompt => prompt?.deviceId === changeFor.deviceId ? null : prompt);
      if (!changeFor) {
        if (!owned) {
          await refreshOwnedDevices();
          if (!useDeviceDirectory.getState().devices.some(device => device.deviceId === proof.deviceId)) await refreshOwnedDevices();
        }
        selectManagedDevice(proof.deviceId);
      }
      setFeedback(changeFor ? 'Web Doctor password updated.' : owned ? 'Device connected to Wi-Fi.' : pairing.name + ' paired.');
    });
  }

  function openWebDoctor(device: OwnedDevice) {
    return work(async () => {
      const key = uid ? await loadDeviceKey(uid, device.deviceId, device.ownershipEpoch) : null;
      if (!key) throw new Error('Connect to the internet once to restore access to this board.');
      const url = await readWebDoctorUrl(device.deviceId, device.ownershipEpoch, key);
      if (alive.current && useDeviceDirectory.getState().uid === uid) await Linking.openURL(url);
    });
  }

  return <View style={styles.section} testID="managed-devices">
    <View style={styles.card} testID="new-devices-card">
      <View style={styles.header}>
        <View style={styles.headerMain}>
          <View style={styles.iconTile}><Bluetooth size={19} color={theme.primary} /></View>
          <View style={styles.itemCopy}>
            <Text role="heading" aria-level={2} style={styles.title}>New devices</Text>
            <Text style={styles.secondary}>{canPair ? 'Find a nearby HyGrow board over Bluetooth.'
              : Platform.OS === 'web' ? 'Use the HyGrow mobile app to pair a device over Bluetooth.'
                : 'Pairing requires a HyGrow mobile build with Bluetooth support.'}</Text>
          </View>
        </View>
        {canPair && !pairingActive && <PressableScale accessibilityRole="button" disabled={busy} onPress={() => scan()}
          style={[styles.action, styles.primaryAction, busy && styles.disabled]}>
          <Plus size={16} color={theme.actionText} /><Text style={styles.primaryActionText}>Add device</Text>
        </PressableScale>}
      </View>

      {passwordPrompt && passwordPrompt.ownerUid === uid && !pairingActive && <View style={styles.subpanel}>
        <Text style={styles.itemTitle}>Change the default Web Doctor password</Text>
        <Text style={styles.secondary}>{passwordPrompt.name} is paired. Hold BOOT for 3 seconds and release, then choose a new password.</Text>
        <View style={styles.actions}>
          <Button label="Change password" onPress={() => scan({ device: passwordPrompt, action: 'password' })}
            theme={theme} styles={styles} disabled={busy} />
          <Button label="Later" onPress={() => setPasswordPrompt(null)} theme={theme} styles={styles} disabled={busy} />
        </View>
      </View>}

      {nearby !== null && !pairing && <View style={styles.subpanel}>
        <Text style={styles.itemTitle}>{setup ? `Find ${setup.device.name}` : 'Nearby devices'}</Text>
        <Text style={styles.secondary}>Hold BOOT for 3 seconds and release to put an existing board in Bluetooth setup.</Text>
        {busy ? <View style={styles.statusRow} accessibilityLiveRegion="polite">
          <ActivityIndicator color={theme.primary} /><Text style={styles.secondary}>Searching for HyGrow devices…</Text>
        </View> : !nearby.length && !error && <Text accessibilityLiveRegion="polite" style={styles.secondary}>No nearby HyGrow devices found.</Text>}
        <View style={styles.optionList}>
          {nearby.map(device => <OptionCard key={device.id} title={device.name} icon={Cpu} onPress={() => choose(device)} disabled={busy} styles={styles} theme={theme} />)}
        </View>
        <View style={styles.actions}><Button label="Cancel" onPress={stopPairing} theme={theme} styles={styles} disabled={busy} />
          <Button label="Scan again" onPress={() => scan(setup)} theme={theme} styles={styles} disabled={busy} /></View>
      </View>}

      {pairing && !changeFor && <View style={styles.subpanel} testID="device-wifi-networks">
        <Text role="heading" aria-level={3} style={styles.title}>Choose Wi-Fi</Text>
        <Text style={styles.secondary}>Connect {pairing.name} to the same Wi-Fi as your phone for local readings.</Text>
        {busy && !dialog ? <View style={styles.statusRow}>
          <ActivityIndicator color={theme.primary} /><Text style={styles.secondary}>Looking for Wi-Fi networks…</Text>
        </View> : <>
          {wifiOptions.length === 0 && <Text style={styles.secondary}>No networks found. You can enter the network name manually.</Text>}
          <View style={styles.optionList}>
            {wifiOptions.map(network => <OptionCard key={network} title={network} icon={Wifi}
              description={connectedSsid === network ? 'Connected on this phone' : undefined}
              onPress={() => selectNetwork(network)} disabled={busy} styles={styles} theme={theme} />)}
            <OptionCard title="Enter network manually" icon={Plus} onPress={() => selectNetwork()}
              disabled={busy} styles={styles} theme={theme} />
          </View>
        </>}
        <Button label="Cancel setup" onPress={stopPairing} theme={theme} styles={styles} disabled={busy} />
      </View>}
      {pairingActive && !dialog && error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    </View>

    <View style={styles.pairedSection} testID="paired-devices-card">
      <View style={styles.headerMain}>
        <View style={styles.iconTile}><Cpu size={19} color={theme.primary} /></View>
        <View style={styles.itemCopy}>
          <Text role="heading" aria-level={2} style={styles.title}>Paired devices</Text>
          {devices.length > 0 && <Text style={styles.secondary}>{devices.length} {devices.length === 1 ? 'device' : 'devices'}</Text>}
        </View>
      </View>
      {checkingDevices && <View style={styles.statusRow} accessibilityLiveRegion="polite">
        <ActivityIndicator color={theme.primary} /><Text style={styles.secondary}>Checking for paired devices…</Text>
      </View>}
      {confirmed && !loading && !listError && !devices.length && <View style={styles.card}><Text style={styles.secondary}>No paired devices yet.</Text></View>}
      {listError && <View style={styles.card}>
        <Text accessibilityRole="alert" style={styles.error}>{listError}</Text>
        {devices.length > 0 && <Text style={styles.secondary}>Showing your last saved device list.</Text>}
        <Button label="Retry device list" onPress={() => { void refreshOwnedDevices(); }} theme={theme} styles={styles} disabled={loading} />
      </View>}
      <View style={[styles.deviceGrid, width >= 760 && styles.deviceGridWide]}>
        {devices.map(device => <View key={device.deviceId} style={[styles.deviceSlot, width >= 760 && styles.deviceSlotWide]}>
          <OptionCard title={device.name} description={device.activeCrop || 'No active crop'} icon={Cpu}
            expanded={editing?.deviceId === device.deviceId} disabled={busy} styles={styles} theme={theme}
            indicator={direct ? <DirectDeviceStatus deviceId={device.deviceId} styles={styles} theme={theme} />
              : <DeviceStatus status={reportStatus(device.deviceId, device.ownershipEpoch)} styles={styles} theme={theme} />}
            onPress={() => {
              const alreadyOpen = editing?.deviceId === device.deviceId;
              stopPairing(); setEditing(alreadyOpen ? null : device); setName(device.name); setConfirmRemove(false); setFeedback('');
            }} />
        </View>)}
      </View>

      {editing && <View style={styles.card}>
        <View style={styles.itemCopy}>
          <Text role="heading" aria-level={3} style={styles.title}>{editing.name}</Text>
          <Text selectable style={styles.secondary}>Device UID {editing.deviceId}</Text>
        </View>
        <SetupField label="Device name" value={name} onChange={setName} maxLength={60} styles={styles} theme={theme} disabled={busy} />
        <View style={styles.actions}>
          <Button label="Done" onPress={() => setEditing(null)} theme={theme} styles={styles} disabled={busy} />
          <Button label="Save name" onPress={() => work(async () => {
            await renameOwnedDevice(editing.deviceId, name.trim());
            await refreshOwnedDevices();
            if (alive.current) { setFeedback('Device name saved.'); setEditing(null); }
          })} theme={theme} styles={styles} disabled={busy || !name.trim() || name.trim() === editing.name} />
          {onOpenCrop && <Button label={editing.activeCycleId ? 'Open crop log' : 'Choose crop'}
            onPress={() => onOpenCrop(editing.deviceId)} theme={theme} styles={styles} disabled={busy} />}
          {onOpenThresholds && <Button label="Adjust thresholds" onPress={() => onOpenThresholds(editing.deviceId)}
            theme={theme} styles={styles} disabled={busy} />}
          {canPair && <>
            <Button label="Set up Wi-Fi" onPress={() => scan({ device: editing, action: 'wifi' })}
              theme={theme} styles={styles} disabled={busy} />
            <Button label="Change Web Doctor password" onPress={() => scan({ device: editing, action: 'password' })}
              theme={theme} styles={styles} disabled={busy} />
          </>}
          {canOpenWebDoctor && <Button label="Open Web Doctor" onPress={() => openWebDoctor(editing)}
            theme={theme} styles={styles} disabled={busy} />}
        </View>
        {!confirmRemove ? <Button label="Remove device" onPress={() => setConfirmRemove(true)} theme={theme} styles={styles} disabled={busy} />
          : <View style={styles.subpanel}>
            <Text style={styles.secondary}>This ends the active crop and removes cloud access. Your crop history stays saved. Hold BOOT for 30 seconds and release to clear the board's pairing.</Text>
            <View style={styles.actions}><Button label="Keep device" onPress={() => setConfirmRemove(false)} theme={theme} styles={styles} disabled={busy} />
              <Button label="Confirm removal" theme={theme} styles={styles} disabled={busy} onPress={() => work(async () => {
                await releaseOwnedDevice(editing.deviceId);
                await refreshOwnedDevices();
                if (alive.current) { setEditing(null); setFeedback('Device removed.'); }
              })} /></View>
          </View>}
      </View>}

      {!pairingActive && busy && <ActivityIndicator accessibilityLabel="Updating device" color={theme.primary} />}
      {!pairingActive && error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      {feedback ? <Text accessibilityLiveRegion="polite" style={styles.secondary}>{feedback}</Text> : null}
    </View>

    {pairing && dialog && <Modal visible transparent animationType="fade" onRequestClose={dismissDialog}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.overlay}>
        <View accessibilityViewIsModal style={styles.dialog} testID="device-setup-dialog">
          <ScrollView keyboardShouldPersistTaps="handled" bounces={false} style={styles.dialogScroll} contentContainerStyle={styles.dialogContent}>
            <View style={styles.dialogHeading}>
              <View style={styles.itemCopy}>
                <Text role="heading" aria-level={2} style={styles.dialogTitle}>{changeFor ? 'Change Web Doctor password' : 'Connect to Wi-Fi'}</Text>
                <Text style={styles.secondary}>{dialog === 'network' ? ssid : pairing.name}</Text>
              </View>
              <PressableScale accessibilityRole="button" accessibilityLabel="Close setup dialog" onPress={dismissDialog}
                disabled={busy} style={styles.iconButton}><X size={21} color={theme.textSecondary} /></PressableScale>
            </View>
            <View style={styles.form}>
              {dialog === 'manual' && <SetupField label="Wi-Fi network name" value={ssid} onChange={setSsid}
                maxLength={32} styles={styles} theme={theme} disabled={busy} />}
              {!changeFor && <SetupField label="Wi-Fi password" hint="Leave blank for an open network." value={password}
                onChange={setPassword} secret maxLength={64} styles={styles} theme={theme} disabled={busy} />}
              <SetupField label={changeFor ? 'Current Web Doctor password' : 'Web Doctor password'} value={adminPassword}
                onChange={setAdminPassword} secret maxLength={64} styles={styles} theme={theme} disabled={busy}
                hint={!changeFor && !setup ? `On a new or reset board, use ${defaultDoctorPassword}.` : undefined} />
              {changeFor && <SetupField label="New Web Doctor password" hint="Use at least 8 characters." value={newAdminPassword}
                onChange={setNewAdminPassword} secret maxLength={64} styles={styles} theme={theme} disabled={busy} />}
            </View>
            {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
            <View style={styles.dialogActions}>
              <Button label="Cancel" onPress={dismissDialog} theme={theme} styles={styles} disabled={busy} />
              <Button primary label={busy ? 'Connecting…' : changeFor ? 'Save password' : setup ? 'Update Wi-Fi' : 'Pair device'}
                onPress={pair} theme={theme} styles={styles} disabled={busy || !readyToSubmit} />
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>}
  </View>;
}

type ThemedStyles = ReturnType<typeof createStyles>;
type DeviceTheme = ReturnType<typeof useThemeColors>;

function OptionCard({ title, description, icon: Icon, expanded, disabled, indicator, onPress, styles, theme }: {
  title: string; description?: string; icon: typeof Cpu; expanded?: boolean; disabled?: boolean;
  indicator?: React.ReactNode;
  onPress: () => void; styles: ThemedStyles; theme: DeviceTheme;
}) {
  const Arrow = expanded === undefined ? ChevronRight : expanded ? ChevronUp : ChevronDown;
  return <PressableScale accessibilityRole="button" accessibilityState={{ expanded, disabled }} disabled={disabled}
    onPress={onPress} style={[styles.optionCard, expanded && styles.expandedOption, disabled && styles.disabled]}>
    <View style={styles.iconTile}><Icon size={18} color={theme.primary} /></View>
    <View style={styles.itemCopy}>
      <Text style={styles.itemTitle}>{title}</Text>
      {description && <Text style={styles.secondary}>{description}</Text>}
      {indicator}
    </View>
    <Arrow size={17} color={theme.textSecondary} />
  </PressableScale>;
}

function DirectDeviceStatus({ deviceId, styles, theme }: { deviceId: string; styles: ThemedStyles; theme: DeviceTheme }) {
  const { localAvailable, loading, error } = useSensorData(managedSetId(deviceId));
  const status = localAvailable ? 'online' : loading || !error ? 'checking' : 'offline';
  return <DeviceStatus status={status} styles={styles} theme={theme} />;
}

function DeviceStatus({ status, styles, theme }: { status: 'checking' | 'online' | 'offline'; styles: ThemedStyles; theme: DeviceTheme }) {
  if (status === 'checking') return null;
  const color = status === 'online' ? theme.success : theme.danger;
  return <View style={styles.statusDotRow}>
    <View style={[styles.statusDot, { backgroundColor: color }]} />
    <Text style={[styles.secondary, { color }]}>{status === 'online' ? 'Online' : 'Offline'}</Text>
  </View>;
}

function SetupField({ label, hint, value, onChange, maxLength, secret, disabled, styles, theme }: {
  label: string; hint?: string; value: string; onChange: (value: string) => void; maxLength: number;
  secret?: boolean; disabled?: boolean; styles: ThemedStyles; theme: DeviceTheme;
}) {
  const [visible, setVisible] = useState(false);
  const VisibilityIcon = visible ? EyeOff : Eye;
  return <View style={styles.field}>
    <Text style={styles.fieldLabel}>{label}</Text>
    <View style={styles.inputRow}>
      <TextInput accessibilityLabel={label} value={value} onChangeText={onChange} maxLength={maxLength}
        autoCapitalize="none" autoCorrect={false} autoComplete="off" secureTextEntry={secret && !visible}
        style={styles.input} editable={!disabled} />
      {secret && <PressableScale accessibilityRole="button" accessibilityLabel={`${visible ? 'Hide' : 'Show'} ${label}`}
        onPress={() => setVisible(current => !current)} disabled={disabled} style={styles.iconButton}>
        <VisibilityIcon size={19} color={theme.textSecondary} />
      </PressableScale>}
    </View>
    {hint && <Text style={styles.secondary}>{hint}</Text>}
  </View>;
}

function Button({ label, onPress, styles, theme, disabled, primary }: {
  label: string; onPress: () => void; styles: ReturnType<typeof createStyles>; theme: ReturnType<typeof useThemeColors>;
  disabled?: boolean; primary?: boolean;
}) {
  return <PressableScale accessibilityRole="button" accessibilityState={{ disabled }} style={[
    styles.action, primary && styles.primaryAction, disabled && styles.disabled,
  ]} onPress={onPress} disabled={disabled}>
    <Text style={[styles.actionText, primary && { color: theme.actionText }]}>{label}</Text>
  </PressableScale>;
}

const createStyles = (theme: ReturnType<typeof useThemeColors>) => StyleSheet.create({
  section: { gap: spacing.lg },
  card: { backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.xl, padding: spacing.md, gap: spacing.md },
  pairedSection: { gap: spacing.md },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, flexWrap: 'wrap' },
  headerMain: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flexGrow: 1, flexShrink: 1, flexBasis: 180, minWidth: 0 },
  iconTile: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: borderRadius.md, backgroundColor: theme.activeTint },
  title: { ...typography.h3, color: theme.text },
  secondary: { ...typography.bodySmall, color: theme.textSecondary },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  statusDotRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  statusDot: { width: 6, height: 6, borderRadius: borderRadius.full },
  itemTitle: { ...typography.body, color: theme.text, fontWeight: '700' },
  itemCopy: { flex: 1, minWidth: 0, gap: spacing.xs },
  optionList: { gap: spacing.sm },
  optionCard: { minHeight: 58, paddingVertical: spacing.sm, paddingHorizontal: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.surface, borderRadius: borderRadius.lg },
  expandedOption: { borderColor: theme.primary, backgroundColor: theme.activeTint },
  deviceGrid: { gap: spacing.sm },
  deviceGridWide: { flexDirection: 'row', flexWrap: 'wrap' },
  deviceSlot: { minWidth: 0 },
  deviceSlotWide: { width: '48%' },
  subpanel: { gap: spacing.md, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: theme.border },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  action: { minHeight: 44, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs, paddingHorizontal: spacing.md, borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.md },
  actionText: { ...typography.bodySmall, color: theme.primary, fontWeight: '700', textAlign: 'center', includeFontPadding: false },
  primaryAction: { paddingHorizontal: spacing.md, borderColor: theme.action, backgroundColor: theme.action },
  primaryActionText: { ...typography.bodySmall, color: theme.actionText, fontWeight: '700', textAlign: 'center', includeFontPadding: false },
  disabled: { opacity: 0.5 },
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: spacing.md, backgroundColor: theme.overlay },
  dialog: { width: '100%', maxWidth: 460, maxHeight: '100%', backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: borderRadius.xxl },
  dialogScroll: { flexGrow: 0 },
  dialogContent: { padding: spacing.lg, gap: spacing.lg },
  dialogHeading: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  dialogTitle: { ...typography.h2, color: theme.text },
  dialogActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: spacing.sm },
  form: { gap: spacing.md },
  field: { gap: spacing.sm },
  fieldLabel: { ...typography.h4, color: theme.text },
  inputRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', borderColor: theme.borderStrong, borderWidth: 1, borderRadius: borderRadius.md },
  input: { ...typography.body, flex: 1, minWidth: 0, minHeight: 46, paddingHorizontal: spacing.sm, color: theme.text },
  iconButton: { height: 44, width: 44, alignItems: 'center', justifyContent: 'center' },
  error: { ...typography.bodySmall, color: theme.danger },
});
