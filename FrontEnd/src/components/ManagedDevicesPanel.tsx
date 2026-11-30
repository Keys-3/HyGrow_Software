import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import { Bluetooth, Cpu, Plus, Wifi } from 'lucide-react-native';
import { PressableScale } from './PressableScale';
import { borderRadius, spacing, typography, useThemeColors } from '../theme/theme';
import {
  cancelPairing, changeDoctorPassword, configureWifi, getConnectedWifiSsid, identifyPairingDevice, isDeviceTransportAvailable,
  listPairingDevices, listWifiNetworks, loadDeviceKey, readPairingInfo, recoverWifi, type PairingDevice,
} from '../services/deviceTransport';
import { beginDeviceClaim, releaseOwnedDevice, renameOwnedDevice, type OwnedDevice } from '../services/ownedDevices';
import { refreshOwnedDevices, selectManagedDevice, useDeviceDirectory } from '../store/deviceDirectory';

export function ManagedDevicesPanel() {
  const theme = useThemeColors();
  const styles = createStyles(theme);
  const { uid, devices, loading, error: listError } = useDeviceDirectory();
  const [nearby, setNearby] = useState<PairingDevice[] | null>(null);
  const [pairing, setPairing] = useState<PairingDevice | null>(null);
  const [networks, setNetworks] = useState<string[]>([]);
  const [ssid, setSsid] = useState('');
  const [password, setPassword] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [changeFor, setChangeFor] = useState<OwnedDevice | null>(null);
  const [editing, setEditing] = useState<OwnedDevice | null>(null);
  const [name, setName] = useState('');
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const alive = useRef(false);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; cancelPairing(); };
  }, []);

  function stopPairing() {
    cancelPairing();
    setNearby(null);
    setPairing(null);
    setPassword('');
    setAdminPassword('');
    setNewAdminPassword('');
    setSsid('');
    setNetworks([]);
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

  function scan(changeDevice: OwnedDevice | null = null) {
    return work(async () => {
      setEditing(null);
      stopPairing();
      setChangeFor(changeDevice);
      setNearby([]);
      const found = await listPairingDevices();
      if (alive.current) setNearby(found);
    });
  }

  function choose(device: PairingDevice) {
    return work(async () => {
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
      const owned = devices.find(device => device.deviceId === proof.deviceId && device.ownershipEpoch === proof.ownershipEpoch);
      const key = uid && owned ? await loadDeviceKey(uid, owned.deviceId, owned.ownershipEpoch).catch(() => null) : null;
      try {
        if (changeFor) {
          if (!owned || changeFor.deviceId !== proof.deviceId) throw new Error('Select the Bluetooth entry for ' + changeFor.name + '.');
          if (!key) throw new Error('Connect to the internet once to restore access to this board.');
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
      setChangeFor(null);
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

  return <View style={styles.section} testID="managed-devices">
    <View style={styles.header}>
      <View style={styles.headerTitle}><Cpu size={17} color={theme.primary} /><Text accessibilityRole="header" style={styles.title}>Devices</Text></View>
      {isDeviceTransportAvailable() && <PressableScale accessibilityRole="button" disabled={busy} onPress={() => scan()} style={styles.action}>
        <Plus size={16} color={theme.primary} /><Text style={styles.actionText}>Add device</Text>
      </PressableScale>}
    </View>

    {Platform.OS === 'web' && <Text style={styles.secondary}>Use the mobile app to pair a new device.</Text>}
    {loading && !devices.length && <ActivityIndicator color={theme.primary} />}
    {!loading && !devices.length && nearby === null && <Text style={styles.secondary}>No paired devices.</Text>}
    {devices.map(device => <PressableScale key={device.deviceId} accessibilityRole="button" style={styles.deviceRow}
      onPress={() => { stopPairing(); setEditing(device); setName(device.name); setConfirmRemove(false); setError(''); }}>
      <View style={styles.itemCopy}><Text style={styles.itemTitle}>{device.name}</Text><Text style={styles.secondary}>{device.activeCrop || 'No active crop'}</Text></View>
      <Text style={styles.actionText}>Manage</Text>
    </PressableScale>)}

    {nearby !== null && !pairing && <View style={styles.subpanel}>
      <View style={styles.headerTitle}><Bluetooth size={17} color={theme.primary} /><Text style={styles.itemTitle}>Nearby devices</Text></View>
      <Text style={styles.secondary}>Hold BOOT for 3 seconds and release to put an existing board in Bluetooth setup.</Text>
      {!nearby.length && !busy && <Text style={styles.secondary}>No nearby HyGrow devices found.</Text>}
      {nearby.map(device => <PressableScale key={device.id} accessibilityRole="button" disabled={busy} style={styles.deviceRow} onPress={() => choose(device)}>
        <Text style={styles.itemTitle}>{device.name}</Text>
      </PressableScale>)}
      <View style={styles.actions}><Button label="Cancel" onPress={stopPairing} theme={theme} styles={styles} disabled={busy} />
        <Button label="Scan again" onPress={() => scan(changeFor)} theme={theme} styles={styles} disabled={busy} /></View>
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
        : <Text style={styles.secondary}>A board whose ownership was reset uses hygrowadmin.</Text>}
      <View style={styles.actions}><Button label="Cancel" onPress={stopPairing} theme={theme} styles={styles} disabled={busy} />
        <Button label={changeFor ? 'Save password' : 'Pair device'} onPress={pair} theme={theme} styles={styles}
          disabled={busy || !adminPassword || (changeFor ? newAdminPassword.length < 8 : !ssid.trim())} /></View>
    </View>}

    {editing && <View style={styles.subpanel}>
      <Text style={styles.itemTitle}>{editing.name}</Text>
      {editing.firebaseUid ? <Text selectable style={styles.secondary}>UID {editing.firebaseUid}</Text> : null}
      <TextInput accessibilityLabel="Device name" value={name} onChangeText={setName} maxLength={60} style={styles.input} editable={!busy} />
      <View style={styles.actions}>
        <Button label="Done" onPress={() => setEditing(null)} theme={theme} styles={styles} disabled={busy} />
        <Button label="Save name" onPress={() => work(async () => {
          await renameOwnedDevice(editing.deviceId, name.trim());
          await refreshOwnedDevices();
          if (alive.current) { setFeedback('Device name saved.'); setEditing(null); }
        })} theme={theme} styles={styles} disabled={busy || !name.trim() || name.trim() === editing.name} />
        {isDeviceTransportAvailable() && <>
          <Button label="Set up Wi-Fi" onPress={() => scan()} theme={theme} styles={styles} disabled={busy} />
          <Button label="Change Web Doctor password" onPress={() => scan(editing)} theme={theme} styles={styles} disabled={busy} />
        </>}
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

    {busy && <ActivityIndicator accessibilityLabel="Working" color={theme.primary} />}
    {error || (!devices.length && listError) ? <Text accessibilityRole="alert" style={styles.error}>{error || listError}</Text> : null}
    {feedback ? <Text accessibilityLiveRegion="polite" style={styles.secondary}>{feedback}</Text> : null}
  </View>;
}

function Button({ label, onPress, styles, theme, disabled, selected }: {
  label: string; onPress: () => void; styles: ReturnType<typeof createStyles>; theme: ReturnType<typeof useThemeColors>;
  disabled?: boolean; selected?: boolean;
}) {
  return <PressableScale accessibilityRole="button" accessibilityState={{ disabled, selected }} style={[
    styles.action, selected && { borderColor: theme.primary, backgroundColor: theme.activeTint }, disabled && { opacity: 0.5 },
  ]} onPress={onPress} disabled={disabled}><Text style={styles.actionText}>{label}</Text></PressableScale>;
}

const createStyles = (theme: ReturnType<typeof useThemeColors>) => StyleSheet.create({
  section: { backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.lg, padding: spacing.md, gap: spacing.sm },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, flexWrap: 'wrap' },
  headerTitle: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: { ...typography.h3, color: theme.text },
  secondary: { ...typography.bodySmall, color: theme.textSecondary },
  itemTitle: { ...typography.body, color: theme.text, fontWeight: '700' },
  itemCopy: { flex: 1, minWidth: 0, gap: spacing.xs },
  deviceRow: { minHeight: 50, paddingVertical: spacing.sm, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderTopWidth: 1, borderTopColor: theme.border },
  subpanel: { gap: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: theme.border },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  action: { minHeight: 44, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs, paddingHorizontal: spacing.sm, borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.md },
  actionText: { ...typography.bodySmall, color: theme.primary, fontWeight: '700' },
  input: { minHeight: 44, paddingHorizontal: spacing.sm, color: theme.text, borderColor: theme.border, borderWidth: 1, borderRadius: borderRadius.md },
  error: { ...typography.bodySmall, color: theme.danger },
});
