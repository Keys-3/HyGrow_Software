import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { ArrowLeft, Bluetooth, ChevronRight, Cpu, ExternalLink, Eye, EyeOff, Info, KeyRound, NotebookPen, Pencil, Plus, SlidersHorizontal, Trash2, Wifi, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PressableScale } from './PressableScale';
import { BluetoothScanStatus } from './devices/BluetoothScanStatus';
import { borderRadius, buttonLabelAlignment, spacing, typography, useThemeColors } from '../theme/theme';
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
type DeviceActionsView = 'actions' | 'rename' | 'connection' | 'info' | 'remove';
type PairingScan = { controller: AbortController; selected?: PairingDevice };

export function ManagedDevicesPanel({ onOpenCrop, onOpenThresholds, onStartSetup }: {
  onOpenCrop?: (deviceId: string) => void;
  onOpenThresholds?: (deviceId: string) => void;
  onStartSetup?: () => void;
}) {
  const theme = useThemeColors();
  const { width } = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();
  const narrow = width < 760;
  const desktopLayout = Platform.OS === 'web' && width >= 1024;
  const styles = createStyles(theme, !narrow);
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
  const [actionDeviceId, setActionDeviceId] = useState<string | null>(null);
  const [actionsView, setActionsView] = useState<DeviceActionsView>('actions');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const alive = useRef(false);
  const working = useRef(false);
  const activeScan = useRef<PairingScan | null>(null);
  const canPair = isDeviceTransportAvailable();
  const canOpenWebDoctor = isWebDoctorAvailable();
  const actionDevice = devices.find(device => device.deviceId === actionDeviceId);
  const changeFor = setup?.action === 'password' ? setup.device : null;
  const pairingActive = nearby !== null || pairing !== null;
  const scanning = busy && activeScan.current !== null;
  const checkingDevices = !devices.length && (loading || (!confirmed && !listError));
  const twoColumnDevices = desktopLayout ? width >= 1180 && devices.length > 1 : !narrow;
  const webPairingHelp = desktopLayout
    ? 'In the mobile app, open Manage devices and tap Add device.'
    : 'Pair a device in the mobile app.';
  const wifiOptions = networks.length ? networks : connectedSsid ? [connectedSsid] : [];
  const readyToSubmit = Boolean(adminPassword && (changeFor ? newAdminPassword.length >= 8 : ssid.trim()));

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      activeScan.current?.controller.abort();
      cancelPairing();
    };
  }, []);

  function stopPairing() {
    if (activeScan.current) {
      activeScan.current.selected = undefined;
      activeScan.current.controller.abort();
    }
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

  async function scan(target: TargetedSetup | null = null, refresh = false) {
    if (working.current) return;
    const attempt: PairingScan = { controller: new AbortController() };
    await work(async () => {
      if (!refresh) {
        setActionDeviceId(null);
        stopPairing();
        setSetup(target);
        onStartSetup?.();
      }
      setNearby([]);
      activeScan.current = attempt;
      try {
        const { signal } = attempt.controller;
        const found = await listPairingDevices(signal, device => {
          if (!alive.current || signal.aborted) return;
          setNearby(current => !current || current.some(item => item.id === device.id) ? current : [...current, device]);
        });
        if (alive.current && !signal.aborted) {
          setNearby(current => current && [...current, ...found.filter(device => !current.some(item => item.id === device.id))]);
        }
      } catch (error) {
        if (!attempt.controller.signal.aborted) throw error;
      } finally {
        activeScan.current = null;
      }
    });
    if (alive.current && attempt.selected) return choose(attempt.selected);
  }

  function choose(device: PairingDevice) {
    const scan = activeScan.current;
    if (scan) {
      if (scan.controller.signal.aborted) return;
      scan.selected = device;
      scan.controller.abort();
      return;
    }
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

  function showDeviceActions(device: OwnedDevice) {
    stopPairing();
    setActionDeviceId(device.deviceId);
    setActionsView('actions');
    setName(device.name);
    setFeedback('');
  }

  function closeDeviceActions() {
    if (working.current) return;
    Keyboard.dismiss();
    setError('');
    setActionDeviceId(null);
  }

  function showActionsView(view: DeviceActionsView) {
    Keyboard.dismiss();
    setError('');
    setActionsView(view);
  }

  const newDevices = (
    <View style={[styles.card, desktopLayout && styles.desktopPairingCard]} testID="new-devices-card">
      <View style={styles.header}>
        <View style={[styles.headerMain, styles.newDeviceHeader]}>
          <View style={styles.iconTile}><Bluetooth size={19} color={theme.primary} /></View>
          <View style={styles.itemCopy}>
            <Text role="heading" aria-level={2} style={styles.title}>New devices</Text>
            {!pairingActive && <Text style={styles.secondary}>{canPair ? 'Hold BOOT for 3 seconds, then release.'
              : Platform.OS === 'web' ? webPairingHelp : 'Use a build with Bluetooth support.'}</Text>}
          </View>
        </View>
        {canPair && !pairingActive && <PressableScale accessibilityRole="button" disabled={busy} onPress={() => scan()}
          style={[styles.action, styles.primaryAction, busy && styles.disabled]}>
          <Plus size={16} color={theme.actionText} /><Text style={[styles.actionText, { color: theme.actionText }]}>Add device</Text>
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
        <Text role="heading" aria-level={3} style={styles.itemTitle}>{setup ? `Find ${setup.device.name}` : 'Nearby devices'}</Text>
        {setup && nearby.length === 0 && <Text style={styles.secondary}>Hold BOOT for 3 seconds, then release.</Text>}
        {scanning ? <BluetoothScanStatus found={nearby.length} />
          : busy ? <View style={styles.statusRow}><ActivityIndicator color={theme.primary} />
            <Text style={styles.secondary}>Checking device…</Text></View>
          : !nearby.length && !error && <Text accessibilityLiveRegion="polite" style={styles.secondary}>No devices found.</Text>}
        {nearby.length > 0 && <View style={styles.optionList}>
          {nearby.map(device => <OptionCard key={device.id} title={device.name} icon={Cpu} onPress={() => choose(device)} disabled={busy && !scanning} styles={styles} theme={theme} />)}
        </View>}
        <View style={styles.actions}><Button label="Cancel" onPress={stopPairing} theme={theme} styles={styles} disabled={busy && !scanning} />
          {!busy && <Button label="Scan again" onPress={() => scan(setup, true)} primary theme={theme} styles={styles} />}</View>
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
  );

  const pairedDevices = (
    <View style={[styles.pairedSection, desktopLayout && styles.desktopPairedSection]} testID="paired-devices-card">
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
      <View style={[styles.deviceGrid, twoColumnDevices && styles.deviceGridWide]}>
        {devices.map(device => <View key={device.deviceId} style={[styles.deviceSlot,
          twoColumnDevices && (desktopLayout ? styles.desktopDeviceSlot : styles.deviceSlotWide)]}>
          <OptionCard title={device.name} description={device.activeCrop || 'No active crop'} icon={Cpu}
            accessibilityLabel={`Actions for ${device.name}`} desktopDevice={desktopLayout} disabled={busy} styles={styles} theme={theme}
            indicator={direct ? <DirectDeviceStatus deviceId={device.deviceId} styles={styles} theme={theme} />
              : <DeviceStatus status={reportStatus(device.deviceId, device.ownershipEpoch)} styles={styles} theme={theme} />}
            onPress={() => showDeviceActions(device)} />
        </View>)}
      </View>

      {!actionDevice && !pairingActive && error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      {feedback ? <Text accessibilityLiveRegion="polite" style={styles.secondary}>{feedback}</Text> : null}
    </View>
  );

  return <View testID="managed-devices">
    <View style={[styles.section, desktopLayout && styles.desktopWorkspace]} testID="manage-devices-layout">
      {desktopLayout ? <>{pairedDevices}{newDevices}</> : <>{newDevices}{pairedDevices}</>}
    </View>
    {actionDevice && <Modal visible transparent animationType="fade" onRequestClose={closeDeviceActions}>
      <View style={styles.sheetOverlay}>
        <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={closeDeviceActions} />
        <KeyboardAvoidingView pointerEvents="box-none" behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={[styles.sheetPosition, narrow && styles.bottomSheetPosition]}>
          <View role="dialog" accessibilityLabel="Device actions" accessibilityViewIsModal testID="device-action-sheet"
            style={[styles.sheet, narrow && styles.bottomSheet, narrow && { paddingBottom: Math.max(spacing.md, bottom) }]}>
            <View style={styles.sheetHeading}>
              {actionsView === 'actions' ? <View style={styles.iconTile}><Cpu size={19} color={theme.primary} /></View>
                : <PressableScale accessibilityRole="button" accessibilityLabel="Back to device actions" style={styles.iconButton}
                  disabled={busy} onPress={() => showActionsView('actions')}><ArrowLeft size={20} color={theme.primary} /></PressableScale>}
              <View style={styles.itemCopy}>
                <Text role="heading" aria-level={2} style={styles.dialogTitle}>{
                  { actions: actionDevice.name, rename: 'Edit name', connection: 'Connection settings', info: 'Device information', remove: 'Remove device?' }[actionsView]
                }</Text>
                <Text style={styles.secondary}>{actionsView === 'actions' ? actionDevice.activeCrop || 'No active crop' : actionDevice.name}</Text>
              </View>
              <View style={styles.sheetHeaderActions}>
                <PressableScale accessibilityRole="button" accessibilityLabel="Close device actions" onPress={closeDeviceActions}
                  disabled={busy} style={[styles.iconButton, styles.sheetClose]}><X size={21} color={theme.textSecondary} /></PressableScale>
                {actionsView === 'actions' && !direct && <DeviceStatus status={reportStatus(actionDevice.deviceId, actionDevice.ownershipEpoch)} styles={styles} theme={theme} />}
              </View>
            </View>
            <ScrollView key={actionsView} keyboardShouldPersistTaps="handled" bounces={false} style={styles.dialogScroll}>
              {actionsView === 'actions' && <>
                <SheetAction icon={Pencil} label="Edit name" theme={theme} styles={styles} onPress={() => { setName(actionDevice.name); showActionsView('rename'); }} />
                {onOpenCrop && <SheetAction icon={NotebookPen} label={actionDevice.activeCycleId ? 'Crop log' : 'Choose crop'} theme={theme} styles={styles}
                  onPress={() => { closeDeviceActions(); onOpenCrop(actionDevice.deviceId); }} />}
                {onOpenThresholds && <SheetAction icon={SlidersHorizontal} label="Adjust thresholds" theme={theme} styles={styles}
                  onPress={() => { closeDeviceActions(); onOpenThresholds(actionDevice.deviceId); }} />}
                {(canPair || canOpenWebDoctor) && <SheetAction icon={Wifi} label="Connection settings" theme={theme} styles={styles}
                  onPress={() => showActionsView('connection')} />}
                <SheetAction icon={Info} label="Device information" theme={theme} styles={styles} onPress={() => showActionsView('info')} />
              </>}
              {actionsView === 'rename' && <View style={styles.sheetForm}>
                <SetupField label="Device name" value={name} onChange={setName} maxLength={60} styles={styles} theme={theme} disabled={busy} />
                <View style={styles.dialogActions}>
                  <Button label="Cancel" onPress={() => showActionsView('actions')} theme={theme} styles={styles} disabled={busy} />
                  <Button label={busy ? 'Saving…' : 'Save name'} primary onPress={() => work(async () => {
                    await renameOwnedDevice(actionDevice.deviceId, name.trim());
                    await refreshOwnedDevices();
                    if (alive.current) { setActionDeviceId(null); setFeedback('Device name saved.'); }
                  })} theme={theme} styles={styles} disabled={busy || !name.trim() || name.trim() === actionDevice.name} />
                </View>
              </View>}
              {actionsView === 'connection' && <>
                {canPair && <>
                  <SheetAction icon={Wifi} label="Set up Wi-Fi" theme={theme} styles={styles} disabled={busy}
                    onPress={() => scan({ device: actionDevice, action: 'wifi' })} />
                  <SheetAction icon={KeyRound} label="Change Web Doctor password" theme={theme} styles={styles} disabled={busy}
                    onPress={() => scan({ device: actionDevice, action: 'password' })} />
                </>}
                {canOpenWebDoctor && <SheetAction icon={ExternalLink} label={busy ? 'Opening Web Doctor…' : 'Open Web Doctor'} theme={theme}
                  styles={styles} disabled={busy} onPress={() => openWebDoctor(actionDevice)} />}
              </>}
              {actionsView === 'info' && <>
                <View style={styles.sheetForm}>
                  <Text style={styles.fieldLabel}>Device UID</Text>
                  <Text selectable style={styles.secondary}>{actionDevice.deviceId}</Text>
                </View>
                <SheetAction icon={Trash2} label="Remove device" theme={theme} styles={styles} danger onPress={() => showActionsView('remove')} />
              </>}
              {actionsView === 'remove' && <View style={styles.sheetForm}>
                <Text style={styles.secondary}>Removing this device ends the active crop and removes cloud access. Your crop history stays saved.</Text>
                <Text style={styles.secondary}>To clear pairing on the board, hold BOOT for 30 seconds and release.</Text>
                <View style={styles.dialogActions}>
                  <Button label="Keep device" onPress={() => showActionsView('info')} theme={theme} styles={styles} disabled={busy} />
                  <Button label={busy ? 'Removing…' : 'Remove device'} danger onPress={() => work(async () => {
                    await releaseOwnedDevice(actionDevice.deviceId);
                    await refreshOwnedDevices();
                    if (alive.current) { setActionDeviceId(null); setFeedback('Device removed.'); }
                  })} theme={theme} styles={styles} disabled={busy} />
                </View>
              </View>}
              {error ? <Text accessibilityRole="alert" style={[styles.error, styles.sheetError]}>{error}</Text> : null}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>}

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

function OptionCard({ title, description, icon: Icon, accessibilityLabel, desktopDevice, disabled, indicator, onPress, styles, theme }: {
  title: string; description?: string; icon: typeof Cpu; accessibilityLabel?: string; disabled?: boolean;
  desktopDevice?: boolean;
  indicator?: React.ReactNode;
  onPress: () => void; styles: ThemedStyles; theme: DeviceTheme;
}) {
  return <PressableScale accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityState={{ disabled }} disabled={disabled}
    onPress={onPress} style={[styles.optionCard, desktopDevice && styles.desktopDeviceCard, disabled && styles.disabled]}>
    <View style={styles.iconTile}><Icon size={18} color={theme.primary} /></View>
    <View style={styles.itemCopy}>
      <Text style={styles.itemTitle}>{title}</Text>
      {description && <Text style={styles.secondary}>{description}</Text>}
      {!desktopDevice && indicator}
    </View>
    {desktopDevice && indicator}
    <ChevronRight size={17} color={theme.textSecondary} />
  </PressableScale>;
}

function SheetAction({ icon: Icon, label, onPress, styles, theme, disabled, danger }: {
  icon: typeof Cpu; label: string; onPress: () => void; styles: ThemedStyles; theme: DeviceTheme;
  disabled?: boolean; danger?: boolean;
}) {
  return <PressableScale accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled}
    onPress={onPress} style={[styles.sheetAction, disabled && styles.disabled]}>
    <Icon size={19} color={danger ? theme.danger : theme.primary} />
    <Text style={[styles.sheetActionText, danger && styles.error]}>{label}</Text>
    <ChevronRight size={16} color={theme.textSecondary} />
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

function Button({ label, onPress, styles, theme, disabled, primary, danger }: {
  label: string; onPress: () => void; styles: ReturnType<typeof createStyles>; theme: ReturnType<typeof useThemeColors>;
  disabled?: boolean; primary?: boolean; danger?: boolean;
}) {
  return <PressableScale accessibilityRole="button" accessibilityState={{ disabled }} style={[
    styles.action, primary && styles.primaryAction, disabled && styles.disabled,
  ]} onPress={onPress} disabled={disabled}>
    <Text style={[styles.actionText, primary && { color: theme.actionText }, danger && { color: theme.danger }]}>{label}</Text>
  </PressableScale>;
}

const createStyles = (theme: ReturnType<typeof useThemeColors>, desktop: boolean) => StyleSheet.create({
  section: { gap: spacing.lg },
  desktopWorkspace: { flexDirection: 'row', alignItems: 'flex-start' },
  card: { backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.xl, padding: spacing.md, gap: spacing.md },
  desktopPairingCard: { width: 320, padding: spacing.lg },
  pairedSection: { gap: spacing.md },
  desktopPairedSection: { flex: 1, minWidth: 0, padding: spacing.lg, backgroundColor: theme.surface,
    borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.xl },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, flexWrap: 'wrap' },
  headerMain: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minWidth: 0 },
  newDeviceHeader: { flexGrow: 1, flexShrink: 1, flexBasis: 156 },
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
  desktopDeviceCard: { minHeight: 80, gap: spacing.md, backgroundColor: theme.surfaceLight },
  deviceGrid: { gap: spacing.sm },
  deviceGridWide: { flexDirection: 'row', flexWrap: 'wrap' },
  deviceSlot: { minWidth: 0 },
  deviceSlotWide: { width: '48%' },
  desktopDeviceSlot: { flexBasis: '47%', flexGrow: 1 },
  subpanel: { gap: spacing.md, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: theme.border },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  action: { minHeight: 44, maxWidth: '100%', alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.md },
  actionText: { ...typography.bodySmall, ...buttonLabelAlignment, flexShrink: 1, color: theme.primary, fontWeight: '700' },
  primaryAction: { paddingHorizontal: spacing.md, borderColor: theme.action, backgroundColor: theme.action },
  disabled: { opacity: 0.5 },
  sheetOverlay: { flex: 1, backgroundColor: theme.overlay },
  sheetPosition: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: spacing.md },
  bottomSheetPosition: { justifyContent: 'flex-end', padding: 0 },
  sheet: { width: '100%', maxWidth: 560, maxHeight: '90%', paddingTop: desktop ? 12 : spacing.sm, paddingBottom: desktop ? 12 : spacing.sm, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.xxl },
  bottomSheet: { maxWidth: '100%', borderBottomLeftRadius: 0, borderBottomRightRadius: 0, borderBottomWidth: 0 },
  sheetHeading: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  sheetHeaderActions: { alignSelf: 'flex-start', alignItems: 'flex-end' },
  sheetClose: { marginRight: -spacing.sm },
  sheetAction: { minHeight: desktop ? 54 : 48, paddingHorizontal: spacing.sm, paddingVertical: spacing.sm, marginHorizontal: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderTopWidth: 1, borderTopColor: theme.border },
  sheetActionText: { ...typography.body, color: theme.text, fontWeight: '600', flex: 1 },
  sheetForm: { padding: spacing.md, gap: spacing.md },
  sheetError: { padding: spacing.md },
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
