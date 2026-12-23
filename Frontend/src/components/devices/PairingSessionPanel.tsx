import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Keyboard, StyleSheet, Text, View } from 'react-native';
import { BluetoothConnected, ChevronRight, Lightbulb, Lock, Plus, RefreshCw, Wifi } from 'lucide-react-native';
import { captureAuthSession } from '../../services/authHeaders';
import { openPairingSession, readPairingInfo, supportsPairingSession,
  type PairingDevice, type PairingInfo, type PairingSession, type PairingStatus, type WifiNetwork } from '../../services/deviceTransport';
import { beginDeviceClaim, cancelDeviceClaim, type OwnedDevice } from '../../services/ownedDevices';
import { useDeviceDirectory } from '../../store/deviceDirectory';
import { spacing, typography } from '../../theme/theme';
import type { DeviceTheme, ThemedStyles } from '../ManagedDevicesPanel';
import { PressableScale } from '../PressableScale';
import { Button, SetupField } from './DeviceControls';

type Props = {
  uid: string;
  pairing: PairingDevice;
  info: PairingInfo;
  owner?: OwnedDevice;
  getOwnerKey: (device: OwnedDevice) => Promise<{ key: string; current: () => boolean }>;
  defaultPassword: string;
  onCancel: () => void;
  onReconnect: () => void;
  onFinish: (ssid: string | null, usedDefaultPassword: boolean) => void;
  onStep?: () => void;
  theme: DeviceTheme;
  styles: ThemedStyles;
};
type Choice = WifiNetwork | 'saved' | 'hidden';
type Action = 'verify' | 'scan' | 'identify' | 'join';

function message(error: unknown) {
  return error instanceof Error ? error.message : 'The board did not respond. Stay nearby and try again.';
}

function needsReconnect(error: unknown) {
  const code = (error as { code?: string })?.code;
  return !!code && ['disconnected', 'connection_lost', 'bluetooth_timeout', 'bluetooth_io',
    'invalid_response', 'claim_expired', 'invalid_claim'].includes(code);
}

function signalLevel(rssi: number) {
  return rssi >= -55 ? 4 : rssi >= -67 ? 3 : rssi >= -75 ? 2 : 1;
}

export function SignalBars({ rssi, theme }: { rssi: number; theme: DeviceTheme }) {
  const level = signalLevel(rssi);
  return <View accessible accessibilityLabel={level + ' of 4 signal bars, ' + rssi + ' dBm'} style={layout.bars}>
    {[5, 9, 13, 17].map((height, i) =>
      <View key={height} style={[layout.bar, { height, backgroundColor: i < level ? theme.success : theme.borderStrong,
        opacity: i < level ? 1 : 0.45 }]} />)}
  </View>;
}

const metrics = [
  ['Air', '°C', 1], ['Humidity', '%', 0], ['Water', '°C', 1], ['TDS', ' ppm', 0],
  ['Light', ' lx', 0], ['pH', '', 2], ['Level', '%', 0], ['VPD', ' kPa', 2],
] as const;

function BoardReadings({ status, theme, styles }: { status: PairingStatus | null; theme: DeviceTheme; styles: ThemedStyles }) {
  const [expanded, setExpanded] = useState(false);
  if (!status || status.age === null || status.v.every(v => v === null)) {
    return <Text style={styles.secondary}>Waiting for the first sensor sample…</Text>;
  }
  const age = Math.floor(status.age / 1000);
  const ageLabel = age < 1 ? 'just now' : age < 60 ? age + 's ago' : Math.floor(age / 60) + 'm ago';
  return <View style={layout.samples}>
    <PressableScale accessibilityRole="button" accessibilityState={{ expanded }} style={layout.sampleToggle}
      onPress={() => setExpanded(value => !value)}>
      <Text style={[styles.secondary, layout.grow]}>Board readings · {ageLabel}</Text>
      <Text style={styles.actionText}>{expanded ? 'Show less' : 'Show all'}</Text>
    </PressableScale>
    <View style={layout.metrics}>
      {metrics.map(([label, unit, digits], i) => {
        const value = status.v[i];
        if (!expanded && (value === null || status.v.slice(0, i).filter(v => v !== null).length >= 3)) return null;
        return <View key={label} style={layout.metric}>
          <Text style={[layout.caption, { color: theme.textSecondary }]}>{label}</Text>
          <Text style={[styles.fieldLabel, layout.number]}>{value === null ? '—' : value.toFixed(digits) + unit}</Text>
        </View>;
      })}
    </View>
  </View>;
}

export function PairingSessionPanel({ uid, pairing, info, owner, getOwnerKey, defaultPassword,
  onCancel, onReconnect, onFinish, onStep, theme, styles }: Props) {
  const [session, setSession] = useState<PairingSession | null>(null);
  const [status, setStatus] = useState<PairingStatus | null>(null);
  const [action, setAction] = useState<Action | null>(null);
  const [stopping, setStopping] = useState(false);
  const [access, setAccess] = useState('');
  const [networks, setNetworks] = useState<WifiNetwork[]>([]);
  const [selection, setSelection] = useState<Choice | null>(null);
  const [manualSsid, setManualSsid] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [interrupted, setInterrupted] = useState(false);
  const live = useRef(false);
  const authorized = useRef<() => boolean>(() => false);
  const pending = useRef<string | null>(null);
  const cancellation = useRef<Promise<unknown> | null>(null);
  const running = useRef<Action | null>(null);
  const closing = useRef(false);
  const usedDefault = useRef(false);
  const busy = action !== null || stopping;
  const ssid = selection === 'hidden' ? manualSsid : selection && selection !== 'saved' ? selection.ssid : '';
  const secured = selection && typeof selection !== 'string' && selection.secure;
  const shared = { theme, styles };

  function releaseClaim() {
    const claimId = pending.current;
    pending.current = null;
    if (claimId && useDeviceDirectory.getState().uid === uid && captureAuthSession(uid)()) {
      cancellation.current = cancelDeviceClaim(info.deviceId, claimId).catch(() => {});
    }
  }

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      // A join can finish in the cloud even when the phone leaves the screen.
      if (running.current !== 'join') releaseClaim();
    };
  }, []);

  useEffect(() => {
    if (!session || interrupted) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    let missed = 0;
    async function read() {
      if (!session || !active) return;
      if (!authorized.current()) {
        onCancel();
        return;
      }
      if (AppState.currentState === 'active' && !closing.current) {
        try {
          const sample = await session.status();
          if (!active) return;
          if (!authorized.current()) return onCancel();
          missed = 0;
          if (sample.state !== 'paired') setStatus(sample);
        } catch (reason) {
          if (!active) return;
          if (closing.current) { timer = setTimeout(read, 3000); return; }
          setStatus(null);
          if ((needsReconnect(reason) || ++missed >= 2) && running.current !== 'join') {
            setError(message(reason));
            setInterrupted(true);
            return;
          }
        }
      }
      if (active) timer = setTimeout(read, 3000);
    }
    void read();
    return () => { active = false; clearTimeout(timer); };
  }, [session, interrupted]);

  function choose(next: Choice | null) {
    Keyboard.dismiss();
    setSelection(next);
    setPassword('');
    setManualSsid('');
    setError('');
    setNotice('');
    onStep?.();
  }

  async function run(next: Action, work: () => Promise<void>) {
    if (running.current || closing.current) return;
    if (session && !authorized.current()) return onCancel();
    Keyboard.dismiss();
    running.current = next;
    setAction(next);
    setError('');
    setNotice('');
    try {
      await work();
    } catch (reason) {
      if (!live.current || closing.current) return;
      if (needsReconnect(reason)) setInterrupted(true);
      setError(message(reason));
    } finally {
      running.current = null;
      if (live.current) setAction(null);
    }
  }

  async function scan(channel: PairingSession) {
    setAction('scan');
    setNetworks([]);
    const nearby = await channel.scan();
    if (live.current && authorized.current()) setNetworks(nearby);
  }

  function verify() {
    return run('verify', async () => {
      const current = captureAuthSession(uid);
      const valid = () => live.current && current() && useDeviceDirectory.getState().uid === uid;
      usedDefault.current = access === defaultPassword;
      let channel: PairingSession;
      try {
        if (!valid()) throw new Error('Reopen Manage devices to verify this board.');
        const fresh = await readPairingInfo(pairing.id);
        if (!valid()) return;
        if (fresh.deviceId !== info.deviceId || fresh.ownershipEpoch !== info.ownershipEpoch ||
            fresh.resetCounter !== info.resetCounter || !supportsPairingSession(fresh)) {
          setInterrupted(true);
          throw new Error('The board or its ownership changed. Select it again.');
        }
        if (owner) {
          const credentials = await getOwnerKey(owner);
          authorized.current = () => valid() && credentials.current();
          if (!authorized.current()) return;
          channel = await openPairingSession(pairing.id, fresh, credentials.key, access);
        } else {
          authorized.current = valid;
          // Don't race a retry against the previous reservation's cancellation.
          if (cancellation.current) await cancellation.current;
          if (!valid()) return;
          const claim = await beginDeviceClaim(fresh);
          pending.current = claim.claimId;
          if (!valid()) { releaseClaim(); return; }
          channel = await openPairingSession(pairing.id, fresh, claim.pairingKey, access, claim.sealed);
        }
      } catch (reason) {
        releaseClaim();
        throw reason;
      } finally {
        if (live.current) setAccess('');
      }
      if (!authorized.current()) { releaseClaim(); return; }
      setSession(channel);
      onStep?.();
      await scan(channel);
    });
  }

  function join() {
    if (!session || !selection) return;
    return run('join', async () => {
      setPassword('');
      await session.join(ssid, password, selection === 'saved');
      pending.current = null;
      if (authorized.current()) onFinish(ssid, usedDefault.current);
    });
  }

  async function stop() {
    if (!session || closing.current) return;
    if (!authorized.current()) return onCancel();
    closing.current = true;
    setStopping(true);
    setError('');
    try {
      await session.stop();
      if (!live.current) return;
      releaseClaim();
      onFinish(null, false);
    } catch (reason) {
      if (!live.current) return;
      closing.current = false;
      setStopping(false);
      if (needsReconnect(reason)) setInterrupted(true);
      setError(message(reason));
    }
  }

  const errorMessage = !!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>;
  if (interrupted) return <View style={styles.setupStage}>
    <Text style={styles.title}>Check the board</Text>
    {errorMessage}
    <Text style={styles.secondary}>If the board is blinking green, select it again. If it joined Wi-Fi, check its connection in Manage devices.</Text>
    <View style={styles.actionButtons}>
      <Button {...shared} label="Close setup" onPress={onCancel} grouped />
      <Button {...shared} label="Find device" onPress={onReconnect} grouped primary />
    </View>
  </View>;

  if (!session) return <View style={styles.setupStage} testID="verify-pairing-access">
    <View style={layout.copy}>
      <Text style={styles.title} accessibilityRole="header">Verify device access</Text>
      <Text style={styles.secondary}>{owner ? 'Already paired to your account. Change Wi-Fi without removing the board or ending its crop.'
        : info.ownershipEpoch > 0 ? 'With the owner’s permission, pair this board to your account as a co-owner. Keep your phone online for first setup.'
          : 'Keep your phone online for first setup. The board can find Wi-Fi over Bluetooth.'}</Text>
    </View>
    <SetupField {...shared} label="Device access password" value={access} onChange={setAccess} secret maxLength={64} disabled={busy}
      hint={info.ownershipEpoch > 0 ? 'Use the board’s password. You’ll enter the Wi-Fi password next.' : 'New or reset board? Use ' + defaultPassword + '.'} />
    {errorMessage}
    <View style={styles.actionButtons}>
      <Button {...shared} label="Cancel" onPress={onCancel} grouped />
      <Button {...shared} label={busy ? 'Verifying…' : 'Verify device'} onPress={verify} disabled={busy || !access} grouped primary />
    </View>
  </View>;

  return <View style={styles.setupStage} testID="verified-bluetooth-session">
    <View style={styles.statusRow}>
      <BluetoothConnected size={20} color={theme.info} aria-hidden />
      <View style={styles.itemCopy}>
        <Text style={styles.fieldLabel}>Pairing mode · Bluetooth connected</Text>
        <Text style={styles.secondary}>{action === 'join'
          ? status?.state === 'pending' ? 'Wi-Fi joined. Finishing account setup…' : 'Blue flashes mean the board is trying Wi-Fi…'
          : status?.state === 'error' ? 'Two amber flashes mean you can try again here.'
            : 'Keep this screen open. Pairing ends when Wi-Fi connects.'}</Text>
      </View>
    </View>

    {selection ? <View style={styles.actionForm} testID="device-setup-form">
      {selection === 'hidden' ? <SetupField {...shared} label="Hidden Wi-Fi name" value={manualSsid} onChange={setManualSsid}
        maxLength={32} disabled={busy} hint="Enter the exact 2.4 GHz network name." />
        : <View style={styles.statusRow}>
          <Wifi size={19} color={theme.info} aria-hidden />
          <Text style={[styles.title, layout.grow]}>{selection === 'saved' ? 'Keep saved Wi-Fi' : ssid}</Text>
          {selection !== 'saved' && <SignalBars theme={theme} rssi={selection.rssi} />}
        </View>}
      {selection === 'saved' || (selection !== 'hidden' && !secured) ?
        <Text style={styles.secondary}>{selection === 'saved' ? 'The board will try its saved network.' : 'This network is open. Only connect if you trust it.'}</Text>
        : <SetupField {...shared} label="Wi-Fi password" value={password} onChange={setPassword} secret maxLength={64} disabled={busy}
          hint={selection === 'hidden' ? 'Leave blank for an open network.' : undefined} />}
      {errorMessage}
      <View style={styles.actionButtons}>
        <Button {...shared} label="Other networks" onPress={() => choose(null)} grouped disabled={busy} />
        <Button {...shared} label={action === 'join' ? 'Connecting…' : 'Connect to Wi-Fi'} onPress={join} grouped primary
          disabled={busy || (selection !== 'saved' && !ssid) || (!!secured && !password)} />
      </View>
    </View> : <View style={styles.optionList} testID="device-wifi-networks">
      <View style={layout.row}>
        <Text accessibilityRole="header" style={[styles.title, layout.grow]}>Choose Wi-Fi</Text>
        <Button {...shared} label={action === 'scan' ? 'Scanning…' : 'Scan again'} icon={RefreshCw}
          onPress={() => run('scan', () => scan(session))} disabled={busy} />
      </View>
      {errorMessage}
      {action === 'scan' ? <View style={styles.statusRow} accessibilityLiveRegion="polite">
        <ActivityIndicator color={theme.accent} /><Text style={[styles.secondary, layout.grow]}>Checking 2.4 GHz signals at the board…</Text>
      </View> : networks.length ? <>
        <Text style={styles.secondary}>2.4 GHz networks the board sees, strongest first.</Text>
        {networks.map(network => {
          const bars = signalLevel(network.rssi);
          const security = network.secure ? 'Secured' : 'Open';
          return <PressableScale key={network.ssid} accessibilityRole="button" disabled={busy} accessibilityState={{ disabled: busy }}
            accessibilityLabel={network.ssid + ', ' + security + ', ' + bars + ' of 4 signal bars'}
            style={[layout.network, { borderBottomColor: theme.border }]} onPress={() => choose(network)}>
            <SignalBars theme={theme} rssi={network.rssi} />
            <View style={styles.itemCopy}>
              <Text style={styles.itemTitle}>{network.ssid}</Text>
              <Text style={styles.secondary}>{security} · {network.rssi} dBm{bars === 1 ? ' · Weak signal' : ''}</Text>
            </View>
            {network.secure && <Lock size={15} color={theme.textSecondary} aria-hidden />}
            <ChevronRight size={17} color={theme.textSecondary} aria-hidden />
          </PressableScale>;
        })}
      </> : !error && <Text style={styles.secondary}>The board can’t see any 2.4 GHz networks. Move it closer to the router, check that 2.4 GHz is on, then scan again.</Text>}
      <View style={styles.actions}>
        {!!info.hasSavedWifi && <Button {...shared} label="Keep saved Wi-Fi" grouped disabled={busy} onPress={() => choose('saved')} />}
        <Button {...shared} label="Use hidden network" icon={Plus} grouped disabled={busy} onPress={() => choose('hidden')} />
      </View>
    </View>}

    <View style={styles.subpanel}>
      <BoardReadings status={status} {...shared} />
      {!!notice && <Text style={styles.secondary} accessibilityLiveRegion="polite">{notice}</Text>}
      <View style={styles.actions}>
        <Button {...shared} label={action === 'identify' ? 'Blinking…' : 'Identify board'} icon={Lightbulb} grouped disabled={busy}
          onPress={() => run('identify', async () => {
            await session.identify();
            if (authorized.current()) setNotice('Look for the flashing board light.');
          })} />
        <Button {...shared} label={stopping ? 'Stopping…' : 'Turn off pairing'} grouped disabled={stopping}
          onPress={stop} />
      </View>
    </View>
  </View>;
}

const layout = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
  copy: { gap: spacing.xs },
  grow: { flexGrow: 1, flexShrink: 1, minWidth: 0 },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 18, width: 22 },
  bar: { borderRadius: 1, width: 4 },
  network: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 60,
    paddingVertical: spacing.sm, borderBottomWidth: 1 },
  samples: { gap: spacing.xs },
  sampleToggle: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  metric: { minWidth: 66, flexBasis: '28%', flexGrow: 1, gap: spacing.xs },
  caption: { ...typography.caption },
  number: { fontVariant: ['tabular-nums'] },
});
