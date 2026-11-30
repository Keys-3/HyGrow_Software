import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import { Bluetooth, Cpu, Plus, Wifi } from 'lucide-react-native';
import { PressableScale } from './PressableScale';
import { borderRadius, spacing, typography, useThemeColors } from '../theme/theme';
import {
  cancelPairing, changeDoctorPassword, configureWifi, getConnectedWifiSsid, identifyPairingDevice, isDeviceTransportAvailable,
  isWebDoctorAvailable, listPairingDevices, listWifiNetworks, loadDeviceKey, readPairingInfo, readWebDoctorUrl,
  recoverWifi, type PairingDevice,
} from '../services/deviceTransport';
import { beginDeviceClaim, releaseOwnedDevice, renameOwnedDevice, type OwnedDevice } from '../services/ownedDevices';
import { refreshOwnedDevices, selectManagedDevice, useDeviceDirectory } from '../store/deviceDirectory';

const defaultDoctorPassword = 'hygrowadmin';
type DeviceTarget = Pick<OwnedDevice, 'deviceId' | 'name'>;
type TargetedSetup = { device: DeviceTarget; action: 'wifi' | 'password' };

export function ManagedDevicesPanel({ onOpenCrop }: { onOpenCrop?: (deviceId: string) => void }) {
  const theme = useThemeColors();
  const styles = createStyles(theme);
  const { uid, devices, loading, confirmed, error: listError } = useDeviceDirectory();
  const [nearby, setNearby] = useState<PairingDevice[] | null>(null);
  const [pairing, setPairing] = useState<PairingDevice | null>(null);
  const [networks, setNetworks] = useState<string[]>([]);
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
  const canPair = isDeviceTransportAvailable();
  const canOpenWebDoctor = isWebDoctorAvailable();
  const changeFor = setup?.action === 'password' ? setup.device : null;
  const pairingActive = nearby !== null || pairing !== null;
  const checkingDevices = !devices.length && (loading || (!confirmed && !listError));

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; cancelPairing(); };
  }, []);

  function stopPairing() {
    cancelPairing();
    setNearby(null);
    setPairing(null);
    setSetup(null);
    setPassword('');
    setAdminPassword('');
    setNewAdminPassword('');
    setSsid('');
    setNetworks([]);
    setError('');
  }

  async function work(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    setFeedback('');
    try {
      await action();
    } catch (error) {
      if (alive.current) setError(error instanceof Error ? error.message : 'The device action could not finish.');
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  function scan(target: TargetedSetup | null = null) {
    return work(async () => {
      setEditing(null);
      stopPairing();
      setSetup(target);
      setNearby([]);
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
      if (changeFor) return;
      const available = await listWifiNetworks(device.id).catch((): string[] => []);
      const connected = await getConnectedWifiSsid().catch(() => null);
      if (!alive.current) return;
      setNetworks(available);
      setSsid(connected && (!available.length || available.includes(connected)) ? connected : '');
    });
  }

  function pair() {
    if (!pairing || !adminPassword || (!changeFor && !ssid.trim())) return;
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
        } else if (owned && key) {
          await recoverWifi(pairing.id, key, owned.ownershipEpoch, proof.challenge, ssid, password, adminPassword);
        } else {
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
        {nearby.map(device => <PressableScale key={device.id} accessibilityRole="button" disabled={busy} style={styles.deviceRow} onPress={() => choose(device)}>
          <Text style={styles.itemTitle}>{device.name}</Text>
        </PressableScale>)}
        <View style={styles.actions}><Button label="Cancel" onPress={stopPairing} theme={theme} styles={styles} disabled={busy} />
          <Button label="Scan again" onPress={() => scan(setup)} theme={theme} styles={styles} disabled={busy} /></View>
      </View>}

      {pairing && <View style={styles.subpanel}>
        <View style={styles.headerTitle}><Wifi size={17} color={theme.primary} /><Text style={styles.itemTitle}>{pairing.name}</Text></View>
        {!changeFor && <>
        <Text style={styles.secondary}>Choose the Wi-Fi network your phone is using.</Text>
        {networks.slice(0, 10).map(network => <Button key={network} label={network} selected={ssid === network}
          onPress={() => setSsid(network)} theme={theme} styles={styles} disabled={busy} />)}
        <TextInput accessibilityLabel="Wi-Fi network name" placeholder="Wi-Fi network name" placeholderTextColor={theme.textMuted}
          autoCapitalize="none" autoCorrect={false} value={ssid} onChangeText={setSsid} style={styles.input} editable={!busy} />
        <TextInput accessibilityLabel="Wi-Fi password" placeholder="Wi-Fi password" placeholderTextColor={theme.textMuted}
          autoCapitalize="none" autoCorrect={false} secureTextEntry value={password} onChangeText={setPassword} style={styles.input} editable={!busy} />
        </>}
        <TextInput accessibilityLabel="Web Doctor admin password" placeholder="Web Doctor admin password" placeholderTextColor={theme.textMuted}
          autoCapitalize="none" autoCorrect={false} secureTextEntry value={adminPassword} onChangeText={setAdminPassword} style={styles.input} editable={!busy} />
        {changeFor ? <TextInput accessibilityLabel="New Web Doctor password" placeholder="New password (8 characters minimum)"
          placeholderTextColor={theme.textMuted} autoCapitalize="none" autoCorrect={false} secureTextEntry value={newAdminPassword}
          onChangeText={setNewAdminPassword} style={styles.input} editable={!busy} />
          : <Text style={styles.secondary}>A board whose ownership was reset uses {defaultDoctorPassword}.</Text>}
        <View style={styles.actions}><Button label="Cancel" onPress={stopPairing} theme={theme} styles={styles} disabled={busy} />
          <Button label={changeFor ? 'Save password' : 'Pair device'} onPress={pair} theme={theme} styles={styles}
            disabled={busy || !adminPassword || (changeFor ? newAdminPassword.length < 8 : !ssid.trim())} /></View>
      </View>}
      {pairing && busy && <ActivityIndicator accessibilityLabel="Connecting to device" color={theme.primary} />}
      {pairingActive && error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    </View>

    <View style={styles.card} testID="paired-devices-card">
      <View style={styles.headerMain}>
        <View style={styles.iconTile}><Cpu size={19} color={theme.primary} /></View>
        <View style={styles.itemCopy}>
          <Text role="heading" aria-level={2} style={styles.title}>Paired devices</Text>
          <Text style={styles.secondary}>Manage device names, crops, and connections.</Text>
        </View>
      </View>
      {checkingDevices && <View style={styles.statusRow} accessibilityLiveRegion="polite">
        <ActivityIndicator color={theme.primary} /><Text style={styles.secondary}>Checking for paired devices…</Text>
      </View>}
      {confirmed && !loading && !listError && !devices.length && <Text style={styles.secondary}>No paired devices yet.</Text>}
      {listError && <View style={styles.subpanel}>
        <Text accessibilityRole="alert" style={styles.error}>{listError}</Text>
        {devices.length > 0 && <Text style={styles.secondary}>Showing your last saved device list.</Text>}
        <Button label="Retry device list" onPress={() => { void refreshOwnedDevices(); }} theme={theme} styles={styles} disabled={loading} />
      </View>}
      {devices.map(device => <PressableScale key={device.deviceId} accessibilityRole="button"
        accessibilityState={{ expanded: editing?.deviceId === device.deviceId }} disabled={busy} style={styles.deviceRow}
        onPress={() => { stopPairing(); setEditing(device); setName(device.name); setConfirmRemove(false); setFeedback(''); }}>
        <View style={styles.itemCopy}><Text style={styles.itemTitle}>{device.name}</Text><Text style={styles.secondary}>{device.activeCrop || 'No active crop'}</Text></View>
        <Text style={styles.actionText}>Manage</Text>
      </PressableScale>)}

      {editing && <View style={styles.subpanel}>
        <Text style={styles.itemTitle}>{editing.name}</Text>
        <Text selectable style={styles.secondary}>Device UID {editing.firebaseUid || editing.deviceId}</Text>
        <TextInput accessibilityLabel="Device name" value={name} onChangeText={setName} maxLength={60} style={styles.input} editable={!busy} />
        <View style={styles.actions}>
          <Button label="Done" onPress={() => setEditing(null)} theme={theme} styles={styles} disabled={busy} />
          <Button label="Save name" onPress={() => work(async () => {
            await renameOwnedDevice(editing.deviceId, name.trim());
            await refreshOwnedDevices();
            if (alive.current) { setFeedback('Device name saved.'); setEditing(null); }
          })} theme={theme} styles={styles} disabled={busy || !name.trim() || name.trim() === editing.name} />
          {onOpenCrop && <Button label={editing.activeCycleId ? 'Open crop log' : 'Choose crop'}
            onPress={() => onOpenCrop(editing.deviceId)} theme={theme} styles={styles} disabled={busy} />}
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
  </View>;
}

function Button({ label, onPress, styles, theme, disabled, selected }: {
  label: string; onPress: () => void; styles: ReturnType<typeof createStyles>; theme: ReturnType<typeof useThemeColors>;
  disabled?: boolean; selected?: boolean;
}) {
  return <PressableScale accessibilityRole="button" accessibilityState={{ disabled, selected }} style={[
    styles.action, selected && { borderColor: theme.primary, backgroundColor: theme.activeTint }, disabled && styles.disabled,
  ]} onPress={onPress} disabled={disabled}><Text style={styles.actionText}>{label}</Text></PressableScale>;
}

const createStyles = (theme: ReturnType<typeof useThemeColors>) => StyleSheet.create({
  section: { gap: spacing.md },
  card: { backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.xl, padding: spacing.md, gap: spacing.md },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, flexWrap: 'wrap' },
  headerMain: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flex: 1, minWidth: 200 },
  iconTile: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: borderRadius.md, backgroundColor: theme.activeTint },
  headerTitle: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: { ...typography.h3, color: theme.text },
  secondary: { ...typography.bodySmall, color: theme.textSecondary },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  itemTitle: { ...typography.body, color: theme.text, fontWeight: '700' },
  itemCopy: { flex: 1, minWidth: 0, gap: spacing.xs },
  deviceRow: { minHeight: 50, paddingVertical: spacing.sm, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderTopWidth: 1, borderTopColor: theme.border },
  subpanel: { gap: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: theme.border },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  action: { minHeight: 44, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs, paddingHorizontal: spacing.sm, borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.md },
  actionText: { ...typography.bodySmall, color: theme.primary, fontWeight: '700' },
  primaryAction: { paddingHorizontal: spacing.md, borderColor: theme.action, backgroundColor: theme.action },
  primaryActionText: { ...typography.bodySmall, color: theme.actionText, fontWeight: '700' },
  disabled: { opacity: 0.5 },
  input: { minHeight: 44, paddingHorizontal: spacing.sm, color: theme.text, borderColor: theme.border, borderWidth: 1, borderRadius: borderRadius.md },
  error: { ...typography.bodySmall, color: theme.danger },
});
