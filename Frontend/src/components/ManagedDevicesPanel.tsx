import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, AppState, Keyboard, Linking, Platform, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useIsFocused } from 'expo-router';
import { openBrowserAsync } from 'expo-web-browser';
import { ArrowRight, Bluetooth, ChevronRight, CircleAlert, CircleCheck, Clock, CloudUpload, Cpu, Download, Droplets, ExternalLink, Eye, EyeOff, FlaskConical, Info, KeyRound, NotebookPen, Pencil, Plus, RefreshCw, RotateCcw, SlidersHorizontal, Sprout, Sun, Thermometer, Trash2, Users, Waves, Wifi, Zap } from 'lucide-react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { BrandIcon } from './BrandIcon';
import { FloatingNotice } from './FloatingNotice';
import { PressableScale } from './PressableScale';
import { SettingsHeading } from './SettingsLayout';
import { Button, SetupField } from './devices/DeviceControls';
import { PairingSessionPanel, SignalBars } from './devices/PairingSessionPanel';
import { BluetoothScanStatus } from './devices/BluetoothScanStatus';
import { disconnectBluetooth, stopBluetooth, useBluetoothMode } from '../store/bluetoothMode';
import { borderRadius, buttonLabelAlignment, spacing, typography, useThemeColors } from '../theme/theme';
import {
  cancelPairing, canRevealSavedWifiPassword, changeDoctorPassword, configureWifi, getConnectedWifiSsid, identifyPairingDevice, isDeviceTransportAvailable,
  isWebDoctorAvailable, listPairingDevices, listWifiNetworks, loadDeviceKey, readOwnedStatus, readPairingInfo, readWebDoctorUrl,
  recoverWifi, revealSavedWifiPassword, setPairingMode, supportsPairingSession, type PairingDevice, type PairingInfo,
} from '../services/deviceTransport';
import { beginDeviceClaim, fetchDeviceFirmware, fetchDeviceFirmwareReleases, fetchDeviceOwners, installDeviceFirmware, releaseOwnedDevice,
  removeDeviceOwner, renameOwnedDevice, transferDeviceOwnership, type DeviceFirmwareReleases, type DeviceFirmwareStatus, type DeviceOwner, type OwnedDevice } from '../services/ownedDevices';
import { forgetReleasedDevice, managedSetId, refreshOwnedDevices, selectManagedDevice, useDeviceDirectory } from '../store/deviceDirectory';
import useAppStore from '../store/useAppStore';
import useSensorData, { resumeDeviceAfterWifi } from '../hooks/useSensorData';
import { useIllustrationProgress } from '../hooks/useIllustrationProgress';
import { useOwnedDevicePresence } from '../hooks/useOwnedDevicePresence';
import { DeviceCropPhoto } from './DeviceCropPhoto';
import { captureAuthSession } from '../services/authHeaders';
import { boardOrigin, browserLanError, defaultBoardAddress, discoverOwnedLanStatus } from '../services/ownedLocalWeb';
import { readSensorHardware } from '../utils/sensorHardware';

const calibrationSensors = {
  tds: { label: 'Total dissolved solids (TDS)', anchor: 'tds-calibration' },
  water_level: { label: 'Water level', anchor: 'water-level-calibration' },
  ph: { label: 'pH sensor', anchor: 'ph-calibration' },
} as const;
type CalibrationSensor = keyof typeof calibrationSensors;
const hardwareSensors = [
  { metric: 'temperature', label: 'Air temperature and humidity', detail: 'Shared DHT sensor · VPD is calculated', Icon: Thermometer },
  { metric: 'lightIntensity', label: 'Light intensity', Icon: Sun },
  { metric: 'waterLevel', label: 'Water level', Icon: Waves },
  { metric: 'waterTemp', label: 'Water temperature', Icon: Thermometer },
  { metric: 'ph', label: 'pH sensor', Icon: FlaskConical },
  { metric: 'tds', label: 'TDS sensor', Icon: Zap },
] as const;
const hardwareQualityLabel = { fault: 'Sensor fault', simulated: 'Simulated', waiting: 'Waiting for readings' } as const;
const hardwareSettingsAnchor = 'sensor-settings';
const defaultDoctorPassword = 'hygrowadmin';
const pairingInstructions = 'Blinking green means pairing is on. Otherwise hold BOOT for 3 seconds. Release on steady blue, or at 3 seconds on older boards. A 30-second hold resets ownership.';
const browserPairingSteps = [
  ['Check the light', pairingInstructions],
  ['Choose your HyGrow board', 'Select it in the browser’s Bluetooth picker.'],
  ['Verify and connect', 'Enter the device access password, then choose a 2.4 GHz network.'],
];
type DeviceTarget = Pick<OwnedDevice, 'deviceId' | 'name'>;
type TargetedSetup = { device: DeviceTarget; action: 'wifi' | 'password' };
type ConnectionTask = TargetedSetup['action'] | 'reveal' | 'mode';
type WifiInfo = { deviceId: string; epoch: number; ssid: string; pairingMode?: boolean; verified?: boolean; rssi?: number; currentSsid?: string };
const connectionTaskTitles = { wifi: 'Change Wi-Fi network', password: 'Change device access password', reveal: 'Show Wi-Fi password', mode: 'Pairing mode' };
type SetupDialog = 'network' | 'manual' | 'saved' | 'doctor';
type DeviceActionsView = 'actions' | 'rename' | 'connection' | 'calibration' | 'hardware' | 'firmware' | 'owners' | 'info' | 'remove';
type PairingScan = { controller: AbortController; target: TargetedSetup | null; selected?: PairingDevice };

const actionTitles: Record<Exclude<DeviceActionsView, 'actions'>, string> = {
  rename: 'Edit name', connection: 'Connection settings', calibration: 'Calibrate sensor',
  hardware: 'Sensor hardware', firmware: 'Firmware update', owners: 'Device owners', info: 'Device information', remove: 'Remove from my devices?',
};

function dashboardUsesBluetooth() {
  const { phase } = useBluetoothMode.getState();
  return phase !== 'idle' && phase !== 'error';
}

export function ManagedDevicesPanel({ deviceId, initialView = 'actions', initialBackLabel, onBack, onOpenDevice, onOpenCrop, onAssignCrop, onOpenThresholds, onStartSetup, onRemoved }: {
  deviceId?: string;
  initialView?: 'actions' | 'calibration' | 'hardware' | 'firmware';
  initialBackLabel?: string;
  onBack?: () => void;
  onOpenDevice?: (id: string) => void;
  onOpenCrop?: (deviceId: string) => void;
  onAssignCrop?: (device: OwnedDevice) => void;
  onOpenThresholds?: (deviceId: string) => void;
  onStartSetup?: () => void;
  onRemoved?: () => void;
}) {
  const theme = useThemeColors();
  const { width, height, fontScale = 1 } = useWindowDimensions();
  const focused = useIsFocused();
  const contentWidth = width / Math.max(1, fontScale);
  const wide = Platform.OS === 'web' && contentWidth >= 1024 && width >= height;
  const compact = contentWidth < 360;
  const stackActions = contentWidth < 560;
  const styles = createStyles(theme, wide, compact, stackActions, contentWidth >= 720);
  const { uid, devices, activeDeviceId, loading, confirmed, error: listError } = useDeviceDirectory();
  const direct = useAppStore(state => state.connectionMode === 'local');
  const localDevice = useAppStore(state => state.localDevice);
  const reportStatus = useOwnedDevicePresence(uid, focused && !direct && devices.length > 0);
  const [nearby, setNearby] = useState<PairingDevice[] | null>(null);
  const [pairing, setPairing] = useState<PairingDevice | null>(null);
  const [guided, setGuided] = useState<PairingInfo | null>(null);
  const [recentJoin, setRecentJoin] = useState<{ deviceId: string; epoch: number } | null>(null);
  const [savedWifi, setSavedWifi] = useState<'available' | 'none' | 'unsupported'>('none');
  const [pairingEnrolled, setPairingEnrolled] = useState(false);
  const [showNetworks, setShowNetworks] = useState(false);
  const [networks, setNetworks] = useState<string[]>([]);
  const [connectedSsid, setConnectedSsid] = useState<string | null>(null);
  const [dialog, setDialog] = useState<SetupDialog | null>(null);
  const [ssid, setSsid] = useState('');
  const [password, setPassword] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [setup, setSetup] = useState<TargetedSetup | null>(null);
  const [passwordPrompt, setPasswordPrompt] = useState<(DeviceTarget & { ownerUid: string | null }) | null>(null);
  const [actionsView, setActionsView] = useState<DeviceActionsView>(initialView);
  const [name, setName] = useState('');
  const [doctorUrl, setDoctorUrl] = useState('');
  const [wifiInfo, setWifiInfo] = useState<WifiInfo | null>(null);
  const [connectionTask, setConnectionTask] = useState<ConnectionTask | null>(null);
  const [wifiAccessPassword, setWifiAccessPassword] = useState('');
  const [revealedWifi, setRevealedWifi] = useState<string | null>(null);
  const [calibrationSensor, setCalibrationSensor] = useState<CalibrationSensor | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const alive = useRef(false);
  const pageFocused = useRef(focused);
  pageFocused.current = focused;
  const working = useRef(false);
  const activeScan = useRef<PairingScan | null>(null);
  const shouldAutoScan = useRef(true);
  const canPair = isDeviceTransportAvailable();
  const webPairing = Platform.OS === 'web' && canPair;
  const canOpenWebDoctor = isWebDoctorAvailable();
  const actionDevice = devices.find(device => device.deviceId === deviceId);
  const connection = actionDevice && wifiInfo?.deviceId === actionDevice.deviceId && wifiInfo.epoch === actionDevice.ownershipEpoch
    ? wifiInfo : undefined;
  const savedSsid = connection?.ssid;
  const bluetoothPairing = useBluetoothMode(link => !!actionDevice && link.uid === uid &&
    link.deviceId === actionDevice.deviceId && link.ownershipEpoch === actionDevice.ownershipEpoch && link.phase === 'connected');
  const modeEnabled = bluetoothPairing ? true : connection?.verified ? connection.pairingMode : undefined;
  const guidedOwner = guided && devices.find(device => device.deviceId === guided.deviceId && device.ownershipEpoch === guided.ownershipEpoch);
  const web = Platform.OS === 'web';
  const changeFor = setup?.action === 'password' ? setup.device : null;
  const pairingActive = nearby !== null || pairing !== null;
  const scanning = busy && activeScan.current !== null;
  const checkingDevices = !devices.length && (loading || (!confirmed && !listError));
  const emptyDirectory = confirmed && !loading && !listError && !devices.length;
  const pairingFirst = !wide || !devices.length;
  const pairingAside = wide && !deviceId && !pairingFirst;
  const onlineCount = direct ? 0 : devices.filter(device => reportStatus(device.deviceId, device.ownershipEpoch) === 'online').length;
  const wifiOptions = networks.length ? networks : connectedSsid ? [connectedSsid] : [];
  const readyToSubmit = Boolean(adminPassword && (changeFor ? newAdminPassword.length >= 8 : dialog === 'saved' || ssid.trim()));

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      activeScan.current?.controller.abort();
      if (!dashboardUsesBluetooth()) cancelPairing();
    };
  }, []);

  useEffect(() => {
    setConnectionTask(null);
    setWifiAccessPassword('');
    setRevealedWifi(null);
  }, [focused, actionsView, uid, actionDevice?.deviceId, actionDevice?.ownershipEpoch, bluetoothPairing]);
  useEffect(() => {
    setActionsView(view => view === 'remove' ? 'info' : view);
    setWifiInfo(null);
    setRecentJoin(null);
    setPasswordPrompt(null);
    if (pairingActive) stopPairing();
  }, [uid, deviceId, actionDevice?.ownershipEpoch]);

  useEffect(() => {
    if (!recentJoin) return;
    const timer = setTimeout(() => setRecentJoin(null), 45000);
    return () => clearTimeout(timer);
  }, [recentJoin]);

  useEffect(() => {
    if (revealedWifi === null) return;
    const timeout = setTimeout(() => setRevealedWifi(null), 30_000);
    const subscription = AppState.addEventListener('change', state => { if (state !== 'active') setRevealedWifi(null); });
    return () => { clearTimeout(timeout); subscription.remove(); };
  }, [revealedWifi]);

  useEffect(() => {
    if (!focused || (actionsView !== 'connection' && actionsView !== 'actions') || !actionDevice || pairingActive ||
        connectionTask || bluetoothPairing || (web && browserLanError())) return;
    let active = true;
    const check = async () => {
      const { key, current } = await deviceKey(actionDevice);
      const status = web ? (await findWebBoard(actionDevice, false)).status
        : await readOwnedStatus(actionDevice.deviceId, actionDevice.ownershipEpoch, key) as Record<string, unknown>;
      if (active && current() && !working.current && typeof status.savedWifiSsid === 'string') {
        recordWifi(actionDevice, status);
      }
    };
    let timeout: ReturnType<typeof setTimeout>;
    const poll = () => {
      if (AppState.currentState !== 'active' || working.current) {
        timeout = setTimeout(poll, 10000);
        return;
      }
      void check().catch(() => {
        if (active && !working.current) setWifiInfo(previous => previous ? { ...previous, verified: false, pairingMode: undefined } : null);
      }).finally(() => { if (active) timeout = setTimeout(poll, 20000); });
    };
    poll();
    return () => { active = false; clearTimeout(timeout); };
  }, [focused, actionsView, uid, actionDevice?.deviceId, actionDevice?.ownershipEpoch, pairingActive, connectionTask, bluetoothPairing]);

  useEffect(() => {
    if (!focused) {
      shouldAutoScan.current = true;
      if (activeScan.current && !activeScan.current.controller.signal.aborted) stopPairing();
      else if (pairingActive) stopPairing();
      return;
    }
    if (!deviceId && canPair && !webPairing && uid && !busy && shouldAutoScan.current && !dashboardUsesBluetooth()) {
      shouldAutoScan.current = false;
      void scan();
    }
  }, [focused, deviceId, canPair, webPairing, uid, busy, pairingActive]);

  function stopPairing() {
    if (activeScan.current) {
      activeScan.current.selected = undefined;
      activeScan.current.controller.abort();
    }
    if (!dashboardUsesBluetooth()) cancelPairing();
    setNearby(null);
    setPairing(null);
    setGuided(null);
    setSavedWifi('none');
    setPairingEnrolled(false);
    setShowNetworks(false);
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
    // An explicit setup request takes over the single radio without closing
    // the board's pairing window. Browsing settings alone keeps readings live.
    disconnectBluetooth();
    const attempt: PairingScan = { controller: new AbortController(), target };
    await work(async () => {
      if (!refresh) {
        stopPairing();
        setSetup(target);
        onStartSetup?.();
      }
      setNearby([]);
      activeScan.current = attempt;
      try {
        const { signal } = attempt.controller;
        if (webPairing) {
          const [chosen] = await listPairingDevices(signal);
          if (!signal.aborted && chosen) attempt.selected = chosen;
          if (alive.current && !signal.aborted) setNearby(null);
          return;
        }
        while (alive.current && !signal.aborted) {
          const found = await listPairingDevices(signal, device => {
            if (!alive.current || signal.aborted) return;
            setNearby(current => !current || current.some(item => item.id === device.id) ? current : [...current, device]);
          });
          if (!alive.current || signal.aborted) break;
          setNearby(current => current && [...current, ...found.filter(device => !current.some(item => item.id === device.id))]);
          // Each native scan rebuilds its connection cache, so carry forward only current discoveries.
          await new Promise(resolve => setTimeout(resolve, 250));
          if (!signal.aborted) setNearby([]);
        }
      } catch (error) {
        if (!attempt.controller.signal.aborted) throw error;
      } finally {
        activeScan.current = null;
      }
    });
    if (alive.current && attempt.selected) return choose(attempt.selected, attempt.target);
  }

  function choose(device: PairingDevice, target = setup) {
    const scan = activeScan.current;
    if (scan) {
      if (scan.controller.signal.aborted) return;
      scan.selected = device;
      scan.controller.abort();
      return;
    }
    return work(async () => {
      try {
        const proof = await readPairingInfo(device.id);
        if (target && proof.deviceId !== target.device.deviceId) {
          throw new Error('Select the Bluetooth entry for ' + target.device.name + '.');
        }
        if (alive.current) {
          if (target?.action !== 'password' && supportsPairingSession(proof)) {
            if (!pageFocused.current || !uid || useDeviceDirectory.getState().uid !== uid) return;
            if (target && !useDeviceDirectory.getState().devices.some(item =>
              item.deviceId === proof.deviceId && item.ownershipEpoch === proof.ownershipEpoch)) {
              throw new Error('Ownership changed. Select Add device to pair again.');
            }
            setGuided(proof);
            setPairing(device);
            return;
          }
          const enrolled = proof.ownershipEpoch > 0;
          setPairingEnrolled(enrolled);
          setSavedWifi(enrolled && proof.hasSavedWifi === undefined ? 'unsupported'
            : enrolled && proof.hasSavedWifi ? 'available' : 'none');
        }
      } catch (error) {
        if (webPairing && !dashboardUsesBluetooth()) cancelPairing();
        throw error;
      }
      if (!alive.current || !pageFocused.current) {
        if (webPairing && !dashboardUsesBluetooth()) cancelPairing();
        return;
      }
      if (target?.action === 'wifi') setShowNetworks(true);
      setPairing(device);
      await identifyPairingDevice(device.id).catch(() => {});
      if (!alive.current) return;
      if (target?.action === 'password') {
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
      const isCurrent = uid ? captureAuthSession(uid) : () => false;
      const proof = await readPairingInfo(pairing.id);
      if (!isCurrent() || !alive.current || !pageFocused.current) throw new Error('Reopen Manage devices to pair this board.');
      const useSavedWifi = dialog === 'saved';
      if (useSavedWifi && proof.hasSavedWifi !== true) throw new Error('Saved Wi-Fi is unavailable. Choose a new network.');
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
          await recoverWifi(pairing.id, key, owned.ownershipEpoch, proof.challenge, ssid, password, adminPassword, useSavedWifi);
        } else {
          if (setup?.action === 'wifi') throw new Error('This board’s pairing changed. Use Add device to pair it again.');
          if (!isCurrent() || !alive.current || (webPairing && !pageFocused.current)) throw new Error('Reopen Manage devices to pair this board.');
          const { deviceId, resetCounter, challenge, proof: signature } = proof;
          const claim = await beginDeviceClaim({ deviceId, resetCounter, challenge, proof: signature });
          if (!isCurrent() || !alive.current || (webPairing && !pageFocused.current)) throw new Error('Reopen Manage devices to pair this board.');
          await configureWifi(pairing.id, claim.pairingKey, claim.sealed, ssid, password, adminPassword, useSavedWifi);
        }
      } finally {
        if (alive.current) { setPassword(''); setAdminPassword(''); setNewAdminPassword(''); }
      }
      if (!alive.current || !isCurrent()) return;
      if (!changeFor && !useSavedWifi) setWifiInfo({ deviceId: proof.deviceId,
        epoch: owned?.ownershipEpoch ?? proof.ownershipEpoch, ssid });
      stopPairing();
      setConnectionTask(null);
      if (usedDefaultPassword) setPasswordPrompt({ deviceId: proof.deviceId, name: pairing.name, ownerUid: uid });
      if (changeFor) setPasswordPrompt(prompt => prompt?.deviceId === changeFor.deviceId ? null : prompt);
      if (!changeFor) {
        if (!owned) {
          await refreshOwnedDevices();
          if (!useDeviceDirectory.getState().devices.some(device => device.deviceId === proof.deviceId)) await refreshOwnedDevices();
        }
        selectManagedDevice(proof.deviceId);
      }
      setFeedback(changeFor ? 'Device access password updated.' : owned ? useSavedWifi ? 'Saved Wi-Fi kept.' : 'Device connected to Wi-Fi.'
        : `${pairing.name} paired.`);
    });
  }

  function finishSession(ssid: string | null, usedDefaultPassword: boolean) {
    if (!guided || !pairing || !uid || !pageFocused.current || useDeviceDirectory.getState().uid !== uid) return;
    stopPairing();
    setConnectionTask(null);
    if (ssid === null) {
      setWifiInfo(previous => previous ? { ...previous, pairingMode: false } : null);
      setFeedback('Pairing is off.');
      return;
    }
    if (guidedOwner) {
      setRecentJoin({ deviceId: guided.deviceId, epoch: guided.ownershipEpoch });
      if (ssid || savedSsid) setWifiInfo({ deviceId: guided.deviceId, epoch: guided.ownershipEpoch, ssid: ssid || savedSsid || '', pairingMode: false });
      selectManagedDevice(guided.deviceId);
      resumeDeviceAfterWifi(guided.deviceId);
    } else {
      if (usedDefaultPassword) setPasswordPrompt({ deviceId: guided.deviceId, name: pairing.name, ownerUid: uid });
      void refreshOwnedDevices(uid).then(async () => {
        if (useDeviceDirectory.getState().uid !== uid) return;
        if (!useDeviceDirectory.getState().devices.some(device => device.deviceId === guided.deviceId)) await refreshOwnedDevices(uid);
        const state = useDeviceDirectory.getState();
        const paired = state.devices.find(device => device.deviceId === guided.deviceId);
        if (alive.current && pageFocused.current && state.uid === uid && paired) {
          setRecentJoin({ deviceId: paired.deviceId, epoch: paired.ownershipEpoch });
          selectManagedDevice(guided.deviceId);
          resumeDeviceAfterWifi(guided.deviceId);
        }
      });
    }
    setFeedback((ssid ? 'Connected to ' + ssid : 'Connected to saved Wi-Fi') + '. Pairing is off.');
  }

  async function deviceKey(device: OwnedDevice) {
    if (!uid) throw new Error('Sign in to connect to this paired board.');
    const current = () => alive.current && pageFocused.current && useAppStore.getState().user?.id === uid && useDeviceDirectory.getState().uid === uid &&
      useDeviceDirectory.getState().devices.some(board => board.deviceId === device.deviceId && board.ownershipEpoch === device.ownershipEpoch);
    let key = await loadDeviceKey(uid, device.deviceId, device.ownershipEpoch);
    if (!key && current()) {
      await refreshOwnedDevices(uid);
      if (current()) key = await loadDeviceKey(uid, device.deviceId, device.ownershipEpoch);
    }
    if (!current()) throw new Error('The selected board or sign-in session changed.');
    if (!key) throw new Error('Connect to the internet to restore access to this board.');
    return { key, current };
  }

  async function findWebBoard(device: OwnedDevice, requestPermission = true) {
    const { key, current } = await deviceKey(device);
    const previousAddress = localDevice?.deviceId === device.deviceId && localDevice.ownershipEpoch === device.ownershipEpoch
      ? localDevice.ip : undefined;
    const result = await discoverOwnedLanStatus(device, key, undefined, { requestPermission, previousAddress });
    if (!current()) throw new Error('Could not verify this paired device.');
    return result;
  }

  function openConnectionTask(task: ConnectionTask | null) {
    Keyboard.dismiss();
    setError('');
    setFeedback('');
    setWifiAccessPassword('');
    setRevealedWifi(null);
    setConnectionTask(task);
  }

  function recordWifi(device: OwnedDevice, status: Record<string, unknown>) {
    if (typeof status.savedWifiSsid !== 'string') return;
    setWifiInfo({ deviceId: device.deviceId, epoch: device.ownershipEpoch, ssid: status.savedWifiSsid, verified: true,
      currentSsid: typeof status.wifiSsid === 'string' ? status.wifiSsid : undefined,
      rssi: typeof status.wifiRssi === 'number' ? status.wifiRssi : undefined,
      pairingMode: typeof status.pairingMode === 'boolean' ? status.pairingMode : undefined });
  }

  function togglePairingMode(device: OwnedDevice) {
    Keyboard.dismiss();
    return work(async () => {
      try {
        if (bluetoothPairing) {
          const session = useBluetoothMode.getState();
          if (session.deviceId !== device.deviceId || session.ownershipEpoch !== device.ownershipEpoch ||
            session.uid !== uid || session.phase !== 'connected') throw new Error('Check the pairing light and try again.');
          await stopBluetooth();
          const result = useBluetoothMode.getState();
          if (result.error) throw new Error(result.error);
          if (!alive.current || !pageFocused.current) return;
          setWifiInfo(null);
          openConnectionTask(null);
          setFeedback('Pairing is off.');
          return;
        }
        const { key, current } = await deviceKey(device);
        const board = web ? await findWebBoard(device) : null;
        const status = board?.status ?? await readOwnedStatus(device.deviceId, device.ownershipEpoch, key) as Record<string, unknown>;
        if (!current()) return;
        if (typeof status.pairingMode !== 'boolean') throw new Error('Update the firmware for app controls. You can still use BOOT.');
        const enable = !modeEnabled;
        let confirmed = status;
        if (status.pairingMode !== enable) {
          await setPairingMode(device.deviceId, device.ownershipEpoch, key, wifiAccessPassword, enable, board?.address);
          // The HTTP acknowledgement queues a request. Verify the next board
          // state before moving the switch, even when BOOT was pressed too.
          for (const delay of [350, 700]) {
            await new Promise(resolve => setTimeout(resolve, delay));
            if (!current()) return;
            confirmed = await readOwnedStatus(device.deviceId, device.ownershipEpoch, key, board?.address) as Record<string, unknown>;
            if (confirmed.pairingMode === enable) break;
          }
        }
        if (!current()) return;
        recordWifi(device, confirmed);
        if (confirmed.pairingMode !== enable) throw new Error('The board did not confirm the change. Check the light and try again.');
        openConnectionTask(connectionTask === 'wifi' ? 'wifi' : null);
        setFeedback(enable ? 'Pairing is on. Look for a blinking green light.' : 'Pairing is off.');
      } finally {
        if (alive.current) setWifiAccessPassword('');
      }
    });
  }

  function checkSavedWifi(device: OwnedDevice) {
    return work(async () => {
      const { key, current } = await deviceKey(device);
      const status = web ? (await findWebBoard(device)).status
        : await readOwnedStatus(device.deviceId, device.ownershipEpoch, key) as Record<string, unknown>;
      if (!current()) return;
      if (typeof status.savedWifiSsid !== 'string') throw new Error('Update this board to firmware 3.2.14 or later to view its saved network.');
      recordWifi(device, status);
    });
  }

  function showWifiPassword(device: OwnedDevice) {
    return work(async () => {
      try {
        const { key, current } = await deviceKey(device);
        const address = web ? (await findWebBoard(device)).address : undefined;
        const password = await revealSavedWifiPassword(device.deviceId, device.ownershipEpoch, key, wifiAccessPassword, address);
        if (!current()) return;
        setRevealedWifi(password);
        setConnectionTask(null);
      } finally {
        if (alive.current) setWifiAccessPassword('');
      }
    });
  }

  function openWebDoctor(device: OwnedDevice, anchor?: string, inApp = false) {
    Keyboard.dismiss();
    return work(async () => {
      setDoctorUrl('');
      let doctor;
      if (web) {
        const hostname = defaultBoardAddress(device.hardwareId || device.deviceId) || defaultBoardAddress(device.deviceId);
        if (!hostname) throw new Error('Could not find this device on Wi-Fi.');
        const address = browserLanError() ? hostname : (await findWebBoard(device)).address;
        doctor = boardOrigin(address) + '/';
      } else {
        const { key, current } = await deviceKey(device);
        doctor = await readWebDoctorUrl(device.deviceId, device.ownershipEpoch, key);
        if (!current()) return;
      }
      const url = anchor ? `${doctor.split('#')[0]}#${anchor}` : doctor;
      if (web) {
        const tab = window.open('about:blank', '_blank');
        if (tab) {
          tab.opener = null;
          tab.location.replace(url);
        } else setDoctorUrl(url);
      } else if (inApp) await openBrowserAsync(url);
      else await Linking.openURL(url);
    });
  }

  function openDevice(device: OwnedDevice) {
    stopPairing();
    onOpenDevice?.(device.deviceId);
  }

  function chooseCalibrationSensor(sensor: CalibrationSensor | null) {
    setCalibrationSensor(sensor);
    setDoctorUrl('');
    setError('');
  }

  function goBack() {
    if (busy && !scanning) return;
    Keyboard.dismiss();
    if (pairingActive) stopPairing();
    if (pairingActive && (deviceId || pairing)) return;
    if (actionsView === initialView && (initialView === 'hardware' || initialView === 'firmware')) onBack?.();
    else if (deviceId && actionsView !== 'actions') showActionsView('actions');
    else onBack?.();
  }

  function showActionsView(view: DeviceActionsView) {
    Keyboard.dismiss();
    setError('');
    setFeedback('');
    setDoctorUrl('');
    setCalibrationSensor(null);
    setActionsView(view);
    onStartSetup?.();
  }

  const setupForm = pairing && dialog && <View style={styles.subpanel} testID="device-setup-form">
    <View style={styles.itemCopy}>
      <Text role="heading" aria-level={3} style={styles.title}>{changeFor ? 'Change device access password' : dialog === 'saved' ? 'Keep saved Wi-Fi' : 'Connect to Wi-Fi'}</Text>
      <Text style={styles.secondary}>{dialog === 'network' ? ssid : pairing.name}</Text>
    </View>
    {dialog === 'manual' && <SetupField label="Wi-Fi network name" value={ssid} onChange={setSsid}
      maxLength={32} styles={styles} theme={theme} disabled={busy} />}
    {!changeFor && dialog !== 'saved' && <SetupField label="Wi-Fi password" hint="Leave blank for an open network." value={password}
      onChange={setPassword} secret maxLength={64} styles={styles} theme={theme} disabled={busy} />}
    <SetupField label={changeFor ? 'Current device access password' : 'Device access password'} value={adminPassword}
      onChange={setAdminPassword} secret maxLength={64} styles={styles} theme={theme} disabled={busy}
      hint={changeFor ? undefined : pairingEnrolled ? 'Ask the owner for this password if they lent you the device.'
        : `On a new or reset board, use ${defaultDoctorPassword}.`} />
    {changeFor && <SetupField label="New device access password" hint="Use at least 8 characters." value={newAdminPassword}
      onChange={setNewAdminPassword} secret maxLength={64} styles={styles} theme={theme} disabled={busy} />}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    <View style={styles.actionButtons}>
      <Button grouped label="Cancel" onPress={dismissDialog} theme={theme} styles={styles} disabled={busy} />
      <Button primary label={busy ? (changeFor ? 'Saving…' : 'Connecting…') : changeFor ? 'Save password' : setup ? 'Update Wi-Fi' : 'Pair device'}
        grouped onPress={pair} theme={theme} styles={styles} disabled={busy || !readyToSubmit} />
    </View>
  </View>;

  const newDevices = (
    <View key="pairing" style={[styles.card, styles.pairingCard,
      wide && !deviceId && (pairingFirst ? styles.mainPairingCard : styles.widePairingCard)]} testID="new-devices-card">
      <View style={styles.pairingHeader}>
        <View style={styles.iconTile}><Bluetooth size={22} color={theme.accent} /></View>
        <View style={styles.itemCopy}>
          <Text role="heading" aria-level={2} style={styles.overviewTitle}>{setup ? connectionTaskTitles[setup.action] : pairing?.name ?? 'Add a new device'}</Text>
        {setup && <Text style={styles.secondary}>{setup.device.name}</Text>}
        </View>
      </View>

      {webPairing && !pairing && <View style={styles.browserSetup}>
        <View style={[styles.browserSteps, !pairingAside && styles.browserStepsInset]}>
          {browserPairingSteps.map(([title, detail], index) => <View key={title} style={styles.pairingStep}>
            <View style={styles.stepNumber}><Text style={styles.stepText}>{index + 1}</Text></View>
            <View style={styles.guideStepCopy}>
              <Text style={styles.guideStepTitle}>{title}</Text>
              <Text style={styles.secondary}>{detail}</Text>
            </View>
          </View>)}
        </View>
        <PressableScale accessibilityRole="button" disabled={busy} onPress={() => scan()}
          style={[styles.action, (pairingAside || width < 600) ? styles.fullAction : styles.pairingAction,
            styles.primaryAction, busy && styles.disabled]}>
          {busy ? <ActivityIndicator size="small" color={styles.primaryActionText.color} />
            : <Plus size={18} color={styles.primaryActionText.color} />}
          <Text accessibilityLiveRegion="polite" style={[styles.actionText, styles.primaryActionText]}>
            {scanning ? 'Waiting for Bluetooth selection…' : busy ? 'Checking board…' : 'Add device'}
          </Text>
        </PressableScale>
      </View>}
      {canPair && !webPairing && !pairingActive && <View style={styles.setupStage}>
        <Text style={styles.secondary}>{pairingInstructions}</Text>
        <Button primary label="Add device" onPress={() => scan()} theme={theme} styles={styles} disabled={busy} stretch />
      </View>}
      {!canPair && (Platform.OS === 'web' ? <>
        <Text style={styles.pairingCopy}>Bluetooth pairing is unavailable in this browser. Pair the board in the HyGrow mobile app or use desktop Chrome or Edge with Bluetooth.</Text>
        <View style={styles.pairingGuide}>
          <PairingPhone styles={styles} theme={theme} />
          <View style={styles.pairingInstructions}>
            {[
              <>Open the <Text style={styles.stepEmphasis}>HyGrow app</Text></>,
              <>Go to <Text style={styles.stepEmphasis}>Manage devices</Text></>,
              <>Select your <Text style={styles.stepEmphasis}>HyGrow board</Text></>,
            ].map((step, index) => <View key={index} style={styles.pairingStep}>
              <View style={styles.stepNumber}><Text style={styles.stepText}>{index + 1}</Text></View>
              <Text style={styles.pairingStepLabel}>{step}</Text>
            </View>)}
          </View>
        </View>
      </> : <Text style={styles.secondary}>Use a HyGrow build with Bluetooth support to pair a board.</Text>)}

      {passwordPrompt && passwordPrompt.ownerUid === uid && !pairingActive && <View style={styles.subpanel}>
        <Text style={styles.itemTitle}>Change the default device access password</Text>
        <Text style={styles.secondary}>{passwordPrompt.name} is paired. {pairingInstructions}</Text>
        <View style={styles.actions}>
          <Button grouped label="Change password" onPress={() => scan({ device: passwordPrompt, action: 'password' })}
            theme={theme} styles={styles} disabled={busy} />
          <Button grouped label="Later" onPress={() => setPasswordPrompt(null)} theme={theme} styles={styles} disabled={busy} />
        </View>
      </View>}

      {nearby !== null && !pairing && !webPairing && <View style={styles.setupStage}>
        {scanning ? <BluetoothScanStatus found={nearby.length} />
          : busy ? <View style={styles.statusRow}><ActivityIndicator color={theme.accent} />
            <Text style={styles.secondary}>Checking device…</Text></View>
          : !nearby.length && !error && <Text accessibilityLiveRegion="polite" style={styles.secondary}>No devices found.</Text>}
        {nearby.length > 0 && <View style={styles.optionList}>
          {nearby.map(device => <OptionCard key={device.id} title={device.name} icon={Cpu} onPress={() => choose(device)} disabled={busy && !scanning} styles={styles} theme={theme} />)}
        </View>}
        {scanning ? <Button label="Cancel search" onPress={stopPairing} theme={theme} styles={styles} stretch />
          : <View style={styles.actions}><Button grouped label="Cancel search" onPress={stopPairing} theme={theme} styles={styles} disabled={busy} />
            {!busy && <Button grouped label="Scan again" onPress={() => scan(setup, true)} primary theme={theme} styles={styles} />}</View>}
        <Text style={styles.scanHelp}>{pairingInstructions}</Text>
      </View>}

      {guided && pairing && uid && focused && <PairingSessionPanel
        key={uid + ':' + guided.deviceId + ':' + guided.ownershipEpoch} uid={uid} pairing={pairing} info={guided}
        owner={guidedOwner || undefined} getOwnerKey={deviceKey} defaultPassword={defaultDoctorPassword}
        onCancel={stopPairing} onReconnect={() => scan(setup)} onFinish={finishSession} onStep={onStartSetup} theme={theme} styles={styles} />}
      {pairing && !guided && !changeFor && !dialog && <View style={styles.setupStage} testID="device-wifi-networks">
        <Text role="heading" aria-level={3} style={styles.title}>Choose Wi-Fi</Text>
        <Text style={styles.secondary}>This board uses earlier setup. Update the board and app for live Bluetooth readings and Wi-Fi signal bars.</Text>
        {!showNetworks ? <View style={styles.optionList}>
          <OptionCard title="Keep saved Wi-Fi" icon={Wifi}
            description={savedWifi === 'none' ? 'This device has no saved network.' : savedWifi === 'unsupported'
              ? 'Update this device to keep its saved network during pairing.' : 'Use the network already saved on the device.'}
            onPress={() => { clearDialog(); setDialog('saved'); }} disabled={busy || savedWifi !== 'available'} styles={styles} theme={theme} />
          <OptionCard title="Connect to a new Wi-Fi network" icon={Plus} description="Choose this when the device moves to a new location."
            onPress={() => setShowNetworks(true)} disabled={busy} styles={styles} theme={theme} />
        </View> : <>
        {!setup && <Button label="Back to Wi-Fi options" onPress={() => setShowNetworks(false)} theme={theme} styles={styles} disabled={busy} />}
        <Text style={styles.secondary}>Choose a 2.4 GHz Wi-Fi network for {pairing.name}.</Text>
        {busy ? <View style={styles.statusRow}>
          <ActivityIndicator color={theme.accent} /><Text style={styles.secondary}>Looking for Wi-Fi networks…</Text>
        </View> : <>
          {wifiOptions.length === 0 && <Text style={styles.secondary}>No networks found. You can enter the network name manually.</Text>}
          <View style={styles.optionList}>
            {wifiOptions.map(network => <OptionCard key={network} title={network} icon={Wifi}
              description={connectedSsid === network ? 'Connected on this phone · Board signal unknown' : undefined}
              onPress={() => selectNetwork(network)} disabled={busy} styles={styles} theme={theme} />)}
            <OptionCard title="Enter network manually" icon={Plus} onPress={() => selectNetwork()}
              disabled={busy} styles={styles} theme={theme} />
          </View>
        </>}
        </>}
        <Button label="Cancel setup" onPress={stopPairing} theme={theme} styles={styles} disabled={busy} centered />
      </View>}
      {setupForm}
      {(pairingActive || webPairing) && !dialog && error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    </View>
  );

  const pairedDevices = (
    <View key="paired" style={[styles.pairedSection, (wide || emptyDirectory) && styles.pairedCard,
      wide && (pairingFirst ? styles.widePairingCard : styles.widePairedSection)]} testID="paired-devices-card">
      <View style={[styles.headerMain, styles.pairedHeader]}>
        <Text role="heading" aria-level={2} style={styles.overviewTitle}>Paired devices</Text>
        {devices.length > 0 && <View style={styles.countBadge}>
          <Text accessible accessibilityLabel={`${devices.length} paired ${devices.length === 1 ? 'device' : 'devices'}`}
            style={styles.stepText}>{devices.length}</Text>
        </View>}
      </View>
      {checkingDevices && <View style={styles.statusRow} accessibilityLiveRegion="polite">
        <ActivityIndicator color={theme.accent} /><Text style={styles.secondary}>Checking for paired devices…</Text>
      </View>}
      {emptyDirectory && <View style={styles.emptyDevices} testID="paired-devices-empty">
        <View style={styles.emptyDeviceIcon}><Cpu size={22} color={theme.accent} /></View>
        <View style={styles.itemCopy}>
          <Text role="heading" aria-level={3} style={styles.itemTitle}>No paired devices yet</Text>
          <Text style={styles.secondary}>Paired boards appear here with their crop and connection status.</Text>
        </View>
      </View>}
      {listError && <View style={styles.card}>
        <Text accessibilityRole="alert" style={styles.error}>{listError}</Text>
        {devices.length > 0 && <Text style={styles.secondary}>Showing your last saved device list.</Text>}
        <Button label="Retry device list" onPress={() => { void refreshOwnedDevices(); }} theme={theme} styles={styles} disabled={loading} centered />
      </View>}
      {devices.length > 0 && <View style={styles.deviceGrid}>
        {devices.map(device => {
          const joined = recentJoin?.deviceId === device.deviceId && recentJoin.epoch === device.ownershipEpoch;
          const cloudStatus = reportStatus(device.deviceId, device.ownershipEpoch);
          const status = guidedOwner === device
            ? <Text style={[styles.secondary, { color: theme.info }]}>Bluetooth setup</Text>
            : direct || joined || device.deviceId === activeDeviceId
              ? <PairedDeviceStatus device={device} direct={direct} recentJoin={joined}
                cloudStatus={cloudStatus} styles={styles} theme={theme} />
              : <DeviceStatus status={cloudStatus} styles={styles} theme={theme} />;
          return <DeviceCard key={device.deviceId} device={device} wide={wide} disabled={!!guided || (busy && !scanning)}
            onPress={() => openDevice(device)} styles={styles} theme={theme} status={status} />;
        })}
      </View>}

      {!webPairing && !actionDevice && !pairingActive && error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    </View>
  );

  const feedbackNotice = <FloatingNotice message={feedback} kind="success" offset={spacing.xl + spacing.md}
    onDismiss={() => setFeedback('')} />;

  if (!deviceId) return <View testID="managed-devices" style={styles.noticeHost}>
    <SettingsHeading title="Manage devices" description="View connected devices and pair new ones." onBack={goBack}
      actions={devices.length > 1 && onlineCount > 0 ? <View style={styles.statusDotRow}>
        <View style={[styles.statusDot, { backgroundColor: theme.success }]} />
        <Text style={styles.secondary}>{onlineCount} {onlineCount === 1 ? 'device' : 'devices'} online</Text>
      </View> : undefined} />
    <View style={[styles.section, wide && styles.wideWorkspace]} testID="manage-devices-layout">
      {pairingFirst ? <>{newDevices}{pairedDevices}</> : <>{pairedDevices}{newDevices}</>}
    </View>
    {feedbackNotice}
  </View>;

  if (!actionDevice) return <View>
    <SettingsHeading title="Device details" backLabel={initialBackLabel ?? 'Manage devices'} onBack={onBack} />
    <View style={styles.card}>
      {listError ? <>
        <Text accessibilityRole="alert" style={styles.error}>{listError}</Text>
        <Button label="Retry device list" onPress={() => { void refreshOwnedDevices(); }} theme={theme} styles={styles} disabled={loading} centered />
      </> : !confirmed || loading ? <View style={styles.statusRow}>
        <ActivityIndicator color={theme.accent} /><Text style={styles.secondary}>Checking device…</Text>
      </View> : <Text style={styles.secondary}>This device isn’t paired with your account.</Text>}
    </View>
  </View>;

  const cropAction = onAssignCrop && <Button label={actionDevice.activeCycleId ? 'Change crop' : 'Assign crop'}
    onPress={() => onAssignCrop(actionDevice)} icon={Sprout} stretch
    theme={theme} styles={styles} />;

  return <View testID="device-detail-content" style={[
    styles.noticeHost,
    actionsView === 'firmware' && styles.firmwareWorkspace,
    (actionsView === 'connection' || actionsView === 'hardware') && styles.connectionWorkspace,
  ]}>
    <SettingsHeading title={actionsView === 'actions' ? actionDevice.name : actionTitles[actionsView]}
      description={actionsView === 'actions' ? undefined : actionDevice.name}
      onBack={goBack} backLabel={actionsView === 'actions' ? 'Manage devices' : initialBackLabel && actionsView === initialView ? initialBackLabel : actionDevice.name} />
    {pairingActive ? newDevices : <View style={[styles.section, wide && actionsView === 'actions' && styles.wideWorkspace]}>
      {actionsView === 'actions' && <View testID="device-crop-card" style={[styles.card, wide && styles.wideDetailSummary]}>
        <View style={[styles.cropDetail, wide && styles.wideCropDetail]}>
          <DeviceCropPhoto crop={actionDevice.activeCrop} wide={wide} large={wide} />
          <View style={styles.cropSummary}>
            <View style={styles.cropSummaryCopy}>
              <Text style={styles.cropLabel}>Current crop</Text>
              <Text style={styles.itemTitle}>{actionDevice.activeCrop || 'No active crop'}</Text>
            </View>
            <View testID="device-crop-status" style={styles.cropStatus}>
              <PairedDeviceStatus device={actionDevice} direct={direct} localVerified={connection?.verified}
                recentJoin={recentJoin?.deviceId === actionDevice.deviceId && recentJoin.epoch === actionDevice.ownershipEpoch}
                cloudStatus={reportStatus(actionDevice.deviceId, actionDevice.ownershipEpoch)} styles={styles} theme={theme} />
            </View>
          </View>
        </View>
        {cropAction}
      </View>}
      <View key={actionsView} style={[actionsView !== 'firmware' && styles.card, wide && actionsView === 'actions' && styles.detailMenu]}>
        {actionsView === 'actions' && <Text role="heading" aria-level={2} style={styles.title}>Device settings</Text>}
        {actionsView === 'actions' && <>
          <PressableScale testID="device-pairing-toggle"
            accessibilityRole={modeEnabled === undefined ? 'button' : 'switch'}
            accessibilityLabel={modeEnabled === undefined ? 'Check pairing mode' : 'Pairing mode'}
            accessibilityState={{ checked: modeEnabled, disabled: busy, expanded: connectionTask === 'mode' }}
            disabled={busy} style={styles.actionRow} onPress={() => {
              if (connectionTask === 'mode') return openConnectionTask(null);
              if (modeEnabled === undefined) {
                if (web && browserLanError() || connection?.verified) return showActionsView('connection');
                return checkSavedWifi(actionDevice);
              }
              openConnectionTask('mode');
            }}>
            <View><Bluetooth size={20} color={theme.info} /></View>
            <View style={styles.ownerCopy}>
              <Text style={styles.itemTitle}>Pairing mode</Text>
              <Text style={styles.secondary}>{bluetoothPairing ? 'On · Bluetooth connected' : modeEnabled === true
                ? 'On · Ready for Bluetooth' : modeEnabled === false ? 'Off · Bluetooth setup'
                : connection?.verified ? 'Update firmware to control pairing' : 'On the same Wi-Fi, check status. Otherwise hold BOOT and release on steady blue.'}</Text>
            </View>
            {modeEnabled === undefined ? <Text style={styles.actionText}>{connection?.verified || (web && browserLanError()) ? 'Details' : 'Check'}</Text>
              : <View style={[styles.pairingTrack, { borderColor: modeEnabled ? theme.info : theme.borderStrong }]}>
                <View style={[styles.pairingThumb, { alignSelf: modeEnabled ? 'flex-end' : 'flex-start',
                  backgroundColor: modeEnabled ? theme.info : theme.textSecondary }]} />
              </View>}
          </PressableScale>
          {connectionTask === 'mode' && <View style={styles.actionForm}>
            <Text style={styles.secondary}>{modeEnabled ? 'Turning off pairing disconnects Bluetooth and keeps your Wi-Fi and owners.'
              : 'Open Bluetooth setup on this board. Look for the blinking green light.'}</Text>
            {!bluetoothPairing && <SetupField label="Device access password" value={wifiAccessPassword} onChange={setWifiAccessPassword}
              secret maxLength={64} disabled={busy} styles={styles} theme={theme} />}
            {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
            <View style={styles.actionButtons}>
              <Button grouped label="Cancel" disabled={busy} onPress={() => openConnectionTask(null)} theme={theme} styles={styles} />
              <Button grouped label={busy ? 'Checking…' : modeEnabled ? 'Turn off pairing' : 'Turn on pairing'}
                primary disabled={busy || (!bluetoothPairing && !wifiAccessPassword)} onPress={() => togglePairingMode(actionDevice)} theme={theme} styles={styles} />
            </View>
          </View>}
          <DeviceAction icon={Wifi} label="Connection settings" theme={theme} styles={styles}
            onPress={() => showActionsView('connection')} />
          <DeviceAction icon={Pencil} label="Edit name" theme={theme} styles={styles} onPress={() => { setName(actionDevice.name); showActionsView('rename'); }} />
          {onOpenCrop && actionDevice.activeCycleId && <DeviceAction icon={NotebookPen} label="Crop log" theme={theme} styles={styles}
            onPress={() => onOpenCrop(actionDevice.deviceId)} />}
          {onOpenThresholds && <DeviceAction icon={SlidersHorizontal} label="Adjust thresholds" theme={theme} styles={styles}
            onPress={() => onOpenThresholds(actionDevice.deviceId)} />}
          <DeviceAction icon={Cpu} label="Sensor hardware" theme={theme} styles={styles} onPress={() => showActionsView('hardware')} />
          <DeviceAction icon={Droplets} label="Calibrate sensor" theme={theme} styles={styles}
            onPress={() => showActionsView('calibration')} />
          {canOpenWebDoctor && <DeviceAction icon={ExternalLink} label={busy ? 'Opening Web Doctor…' : 'Open Web Doctor'} theme={theme} styles={styles}
            disabled={busy} onPress={() => doctorUrl ? void Linking.openURL(doctorUrl) : openWebDoctor(actionDevice)} />}
          {<DeviceAction icon={Download} label="Firmware update" theme={theme} styles={styles}
            onPress={() => showActionsView('firmware')} />}
          <DeviceAction icon={Users} label="Device owners" theme={theme} styles={styles} onPress={() => showActionsView('owners')} />
          <DeviceAction icon={Info} label="Device information" theme={theme} styles={styles} onPress={() => showActionsView('info')} />
        </>}
        {actionsView === 'rename' && <View style={styles.actionForm}>
          <SetupField label="Device name" value={name} onChange={setName} maxLength={60} styles={styles} theme={theme} disabled={busy} />
          <View style={styles.actionButtons}>
            <Button grouped label="Cancel" onPress={() => showActionsView('actions')} theme={theme} styles={styles} disabled={busy} />
            <Button grouped label={busy ? 'Saving…' : 'Save name'} primary onPress={() => work(async () => {
              await renameOwnedDevice(actionDevice.deviceId, name.trim());
              await refreshOwnedDevices();
              if (alive.current) { showActionsView('actions'); setFeedback('Device name saved.'); }
            })} theme={theme} styles={styles} disabled={busy || !name.trim() || name.trim() === actionDevice.name} />
          </View>
        </View>}
        {actionsView === 'calibration' && <>
          {calibrationSensor ? <>
            <Button label="Back to sensors" onPress={() => chooseCalibrationSensor(null)} disabled={busy} theme={theme} styles={styles} />
            <Text role="heading" aria-level={2} style={styles.title}>{calibrationSensors[calibrationSensor].label}</Text>
            {web && <Text style={styles.secondary}>Web Doctor opens in a new tab. Stay on the same Wi-Fi as the board.</Text>}
            {canOpenWebDoctor && <Button primary centered label={busy ? 'Opening calibration…' : web ? 'Open calibration' : 'Calibrate in HyGrow'} disabled={busy} theme={theme} styles={styles}
              onPress={() => doctorUrl ? void Linking.openURL(doctorUrl) : openWebDoctor(actionDevice, calibrationSensors[calibrationSensor].anchor, true)} />}
            {!web && !canOpenWebDoctor && <Text style={styles.secondary}>Update HyGrow to calibrate this device from the app.</Text>}
          </> : <>
            <Text style={styles.secondary}>Choose a sensor. Connect to the same Wi-Fi as the board.</Text>
            {(Object.keys(calibrationSensors) as CalibrationSensor[]).map(sensor => <DeviceAction key={sensor} icon={Droplets}
              label={calibrationSensors[sensor].label} onPress={() => chooseCalibrationSensor(sensor)} disabled={busy} theme={theme} styles={styles} />)}
          </>}
        </>}
        {actionsView === 'connection' && <View testID="device-connection-settings" style={styles.actionForm}>
          <View style={styles.networkSummary}>
            <View style={styles.networkIdentity}>
              <View style={styles.iconTile}><Wifi size={19} color={theme.info} aria-hidden /></View>
              <View style={styles.itemCopy}>
                <Text style={styles.secondary}>{connection?.verified ? 'Connected over local Wi-Fi' : 'Saved Wi-Fi network'}</Text>
                <Text style={styles.itemTitle}>{connection?.verified && connection.currentSsid ? connection.currentSsid :
                  savedSsid === undefined ? 'Network name unavailable' : savedSsid || 'No network saved'}</Text>
                {connection?.verified && typeof connection.rssi === 'number' && <SignalBars rssi={connection.rssi} theme={theme} />}
              </View>
            </View>
            {connectionTask === null && (!web || !browserLanError()) && <PressableScale
              accessibilityRole="button" accessibilityLabel={savedSsid === undefined ? 'Find saved Wi-Fi network' : 'Refresh saved Wi-Fi network'}
              accessibilityState={{ disabled: busy, busy }} disabled={busy} onPress={() => checkSavedWifi(actionDevice)}
              style={styles.networkRefresh}>
              {busy ? <ActivityIndicator size="small" color={theme.info} /> : <RefreshCw size={19} color={theme.info} aria-hidden />}
            </PressableScale>}
          </View>
          {!connection?.verified && !connectionTask && <Text style={styles.secondary}>{recentJoin?.deviceId === actionDevice.deviceId
            ? 'Wi-Fi joined. Connect to the same network to see signal strength.'
            : 'To move this board, use Bluetooth even if the old Wi-Fi is out of range.'}</Text>}
          {connectionTask === null && !!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
          {revealedWifi !== null && <View style={[styles.actionForm, styles.firmwareNotice]}>
            <Text style={styles.secondary}>Saved Wi-Fi password</Text>
            <Text selectable style={styles.itemTitle}>{revealedWifi || 'Open network · No password'}</Text>
            <Button grouped label="Hide Wi-Fi password" icon={EyeOff} onPress={() => setRevealedWifi(null)} theme={theme} styles={styles} />
          </View>}
          {connectionTask ? <View style={[styles.actionForm, styles.firmwareNotice]} testID="device-connection-task">
            <Text role="heading" aria-level={2} style={styles.itemTitle}>{connectionTaskTitles[connectionTask]}</Text>
            {connectionTask === 'reveal' || connectionTask === 'mode' ? <>
              <Text style={styles.secondary}>{connectionTask === 'mode'
                ? modeEnabled ? 'This disconnects any phone setting up this board. The saved Wi-Fi and owners stay the same.'
                  : 'Stay on the board’s Wi-Fi. Nearby users need the device access password to set up this board.'
                : 'Stay on the same Wi-Fi. If you started pairing in the app, turn it off first. Start pairing with BOOT on the board. Release at 3 seconds when the light turns steady blue.'}</Text>
              {(connectionTask !== 'mode' || !bluetoothPairing) && <SetupField label="Device access password" hint="Use the password you set for your HyGrow device."
                value={wifiAccessPassword} onChange={setWifiAccessPassword} secret maxLength={64}
                styles={styles} theme={theme} disabled={busy} />}
            </> : <>
              <Text style={styles.secondary}>{modeEnabled ? 'Pairing is on. Keep Bluetooth on and stay near the board.'
                : modeEnabled === false && connectionTask === 'wifi' ? 'Pairing is off. Turn it on here or hold BOOT for 3 seconds and release on steady blue.'
                  : pairingInstructions}</Text>
              <Text style={styles.secondary}>{connectionTask === 'wifi'
                ? 'Use the device access password, then choose the new 2.4 GHz network. Your crop and owners stay the same.'
                : 'Have the current HyGrow device access password ready.'}</Text>
              {connectionTask === 'wifi' && modeEnabled === false && <>
                <SetupField label="Device access password" value={wifiAccessPassword} onChange={setWifiAccessPassword}
                  hint="Turn on pairing here, or use BOOT and choose Find device." secret maxLength={64}
                  styles={styles} theme={theme} disabled={busy} />
                <Button label={busy ? 'Updating…' : 'Turn on pairing'} primary stretch icon={Bluetooth} disabled={busy || !wifiAccessPassword}
                  onPress={() => togglePairingMode(actionDevice)} theme={theme} styles={styles} />
              </>}
            </>}
            {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
            <View style={styles.actionButtons}>
              <Button grouped label="Cancel" disabled={busy} onPress={() => openConnectionTask(null)} theme={theme} styles={styles} />
              {connectionTask === 'mode' ? <Button grouped label={busy ? 'Updating…' : modeEnabled ? 'Turn off pairing' : 'Turn on pairing'} icon={Bluetooth}
                primary disabled={busy || (!bluetoothPairing && !wifiAccessPassword)} onPress={() => togglePairingMode(actionDevice)} theme={theme} styles={styles} />
                : connectionTask === 'reveal' ? <Button grouped label={busy ? 'Checking…' : 'Show Wi-Fi password'} icon={Eye}
                primary disabled={busy || !wifiAccessPassword} onPress={() => showWifiPassword(actionDevice)} theme={theme} styles={styles} />
                : <Button grouped label={busy ? 'Looking for device…' : 'Find device'} icon={Bluetooth}
                  primary={connectionTask !== 'wifi' || modeEnabled !== false} disabled={busy}
                  onPress={() => { setWifiAccessPassword(''); return scan({ device: actionDevice, action: connectionTask }); }} theme={theme} styles={styles} />}
            </View>
          </View> : <View style={styles.optionList}>
            {(!web || !browserLanError()) && <OptionCard icon={Bluetooth} title={connectionTaskTitles.mode} accent={theme.info}
              description={modeEnabled ? 'On · Tap to turn off' : modeEnabled === false ? 'Off · Tap to turn on' : connection?.verified
                ? 'Update firmware to control pairing here.' : 'Check pairing mode on the board’s Wi-Fi. Away from it? Use BOOT.'}
              disabled={busy || (connection?.verified && modeEnabled === undefined)}
              onPress={() => modeEnabled === undefined ? checkSavedWifi(actionDevice) : openConnectionTask('mode')} styles={styles} theme={theme} />}
            {canPair && <OptionCard icon={RefreshCw} title={connectionTaskTitles.wifi} accent={theme.info}
              description="Choose a network over Bluetooth, even when the board is offline."
              disabled={busy} onPress={() => openConnectionTask('wifi')} styles={styles} theme={theme} />}
            {canRevealSavedWifiPassword() && savedSsid !== '' && revealedWifi === null && <OptionCard icon={Eye}
              title={connectionTaskTitles.reveal} accent={theme.adapt(theme.purple, theme.primary)} disabled={busy} onPress={() => openConnectionTask('reveal')} styles={styles} theme={theme} />}
            {canPair && <OptionCard icon={KeyRound} title={connectionTaskTitles.password} accent={theme.warningDark}
              description="Update the password used to manage this device." disabled={busy} onPress={() => openConnectionTask('password')} styles={styles} theme={theme} />}
            {!canPair && <Text style={styles.secondary}>To change Wi-Fi or the device access password, open this page in the HyGrow app or desktop Chrome or Edge with Bluetooth.</Text>}
          </View>}
        </View>}
        {actionsView === 'info' && <>
          <View style={styles.actionForm}>
            <Text style={styles.fieldLabel}>Device UID</Text>
            <Text selectable style={styles.secondary}>{actionDevice.deviceId}</Text>
          </View>
          <DeviceAction icon={Trash2} label="Remove from my devices" theme={theme} styles={styles} danger onPress={() => showActionsView('remove')} />
        </>}
        {actionsView === 'hardware' && focused && <SensorHardwarePanel device={actionDevice} theme={theme} styles={styles} busy={busy}
          onOpenSettings={canOpenWebDoctor ? () => doctorUrl ? void Linking.openURL(doctorUrl) : openWebDoctor(actionDevice, hardwareSettingsAnchor, true) : undefined} />}
        {actionsView === 'owners' && <DeviceOwners key={uid + ':' + actionDevice.deviceId + ':' + actionDevice.ownershipEpoch}
          deviceId={actionDevice.deviceId} ownershipEpoch={actionDevice.ownershipEpoch} onFeedback={setFeedback}
          theme={theme} styles={styles} />}
        {actionsView === 'firmware' && focused && uid && <FirmwareUpdatePanel
          key={`${uid}:${actionDevice.deviceId}:${actionDevice.ownershipEpoch}`}
          device={actionDevice} ownerUid={uid} theme={theme} styles={styles} />}
        {actionsView === 'remove' && <View style={styles.actionForm}>
          <Text style={styles.secondary}>This ends your active crop and removes the board from your account. Your crop history stays saved.</Text>
          <View style={styles.actionButtons}>
            <Button grouped label="Keep device" onPress={() => showActionsView('info')} theme={theme} styles={styles} disabled={busy} />
            <Button grouped label={busy ? 'Removing…' : 'Remove device'} danger onPress={() => work(async () => {
              if (!uid || !captureAuthSession(uid)()) throw new Error('Sign in again before removing this device.');
              await releaseOwnedDevice(actionDevice.deviceId, actionDevice.ownershipEpoch);
              await forgetReleasedDevice(uid, actionDevice);
              if (alive.current) onRemoved?.();
            })} theme={theme} styles={styles} disabled={busy} />
          </View>
        </View>}
        {actionsView !== 'connection' && connectionTask !== 'mode' && error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      </View>
    </View>}
    {feedbackNotice}
  </View>;
}

export type ThemedStyles = ReturnType<typeof createStyles>;
export type DeviceTheme = ReturnType<typeof useThemeColors>;

function PairingPhone({ styles, theme }: { styles: ThemedStyles; theme: DeviceTheme }) {
  const signal = useIllustrationProgress({ duration: 2800 });
  return <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    pointerEvents="none" style={styles.pairingPhone}>
    <View style={styles.pairingPhoneSpeaker} />
    <BrandIcon size={38} />
    <View style={styles.pairingPhonePlus}><Plus size={13} color={theme.accent} /></View>
    <View style={styles.phoneBluetooth}>
      <Animated.View testID="pairing-phone-pulse" style={[styles.phoneBluetoothPulse, {
        opacity: signal.interpolate({ inputRange: [0, 0.18, 0.49, 0.6, 1], outputRange: [0, 0.7, 0, 0.55, 0] }),
        transform: [{ scale: signal.interpolate({
          inputRange: [0, 0.18, 0.49, 0.6, 1], outputRange: [1, 1, 1.55, 1.06, 1.55],
        }) }],
      }]} />
      <Bluetooth size={16} color={styles.primaryActionText.color} />
    </View>
  </View>;
}

function DeviceCard({ device, wide, status, onPress, disabled, styles, theme }: {
  device: OwnedDevice; wide: boolean; status: React.ReactNode; onPress: () => void; disabled: boolean;
  styles: ThemedStyles; theme: DeviceTheme;
}) {
  const summary = <View style={[styles.deviceSummary, wide && styles.wideDeviceSummary]}>
    <DeviceCropPhoto crop={device.activeCrop} wide={wide} />
    <View style={styles.itemCopy}>
      <View style={styles.deviceNameRow}>
        <Text role="heading" aria-level={3} style={styles.deviceName}>{device.name}</Text>
        {wide && status}
      </View>
      <Text style={styles.cropName}>{device.activeCrop || 'No active crop'}</Text>
      {!wide && status}
    </View>
    {!wide && <ChevronRight size={21} color={theme.textSecondary} />}
  </View>;

  if (!wide) return <PressableScale accessibilityRole="button" accessibilityLabel={`View ${device.name}`} onPress={onPress}
    disabled={disabled} accessibilityState={{ disabled }} style={styles.deviceCard}>{summary}</PressableScale>;
  return <View style={[styles.deviceCard, styles.wideDeviceCard]}>
    {summary}
    <PressableScale accessibilityRole="button" accessibilityLabel={`View ${device.name}`} disabled={disabled} onPress={onPress}
      style={[styles.action, styles.viewDeviceAction, disabled && styles.disabled]}>
      <Text style={styles.actionText}>View device</Text>
      <ArrowRight size={16} color={theme.accent} />
    </PressableScale>
  </View>;
}

function OptionCard({ title, description, icon: Icon, accent, disabled, onPress, styles, theme }: {
  title: string; description?: string; icon: typeof Cpu; accent?: string; disabled?: boolean;
  onPress: () => void; styles: ThemedStyles; theme: DeviceTheme;
}) {
  return <PressableScale accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled}
    onPress={onPress} style={[styles.optionCard, disabled && styles.disabled]}>
    <View style={styles.iconTile}><Icon size={18} color={accent ?? theme.primary} aria-hidden /></View>
    <View style={styles.itemCopy}>
      <Text style={styles.itemTitle}>{title}</Text>
      {description && <Text style={styles.secondary}>{description}</Text>}
    </View>
    <ChevronRight size={17} color={theme.textSecondary} />
  </PressableScale>;
}

function DeviceOwners({ deviceId, ownershipEpoch, onFeedback, theme, styles }: {
  deviceId: string; ownershipEpoch: number; onFeedback: (message: string) => void; theme: DeviceTheme; styles: ThemedStyles;
}) {
  const [owners, setOwners] = useState<DeviceOwner[] | null>(null);
  const [retry, setRetry] = useState(0);
  const [selected, setSelected] = useState<DeviceOwner | null>(null);
  const [transferring, setTransferring] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    request.current = controller;
    setError('');
    fetchDeviceOwners(deviceId, controller.signal).then(({ owners }) => {
      if (!controller.signal.aborted) setOwners(owners);
    }).catch(error => {
      if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'Could not load device owners.');
    });
    return () => controller.abort();
  }, [deviceId, retry]);

  async function remove() {
    if (!selected?.canRemove || removing) return;
    const controller = request.current;
    setRemoving(true);
    setError('');
    try {
      if (transferring) await transferDeviceOwnership(deviceId, selected.id, ownershipEpoch);
      else await removeDeviceOwner(deviceId, selected.id, ownershipEpoch);
      if (controller?.signal.aborted) return;
      if (transferring) {
        setOwners(null);
        setRetry(value => value + 1);
        onFeedback('Ownership transferred to ' + selected.name + '.');
      } else {
        setOwners(previous => previous?.filter(owner => owner.id !== selected.id) ?? null);
      }
      setSelected(null);
    } catch (error) {
      if (!controller?.signal.aborted) setError(error instanceof Error ? error.message : 'Could not update device ownership.');
    } finally {
      if (!controller?.signal.aborted) setRemoving(false);
    }
  }

  return <>
    {!owners && !error && <ActivityIndicator color={theme.accent} accessibilityLabel="Loading device owners" />}
    {owners && <Text style={styles.secondary}>Moving this board? Use Connection settings to change Wi-Fi. To share access, ask your teammate to pair it from their account. Only transfer ownership if they’ll manage owners and firmware.</Text>}
    {owners?.map(owner => <View style={[styles.actionRow, styles.ownerRow]} key={owner.id}>
      <View style={styles.ownerCopy}>
        <Text style={styles.itemTitle}>{owner.name}{owner.isYou && owner.name !== 'You' ? ' (you)' : ''}</Text>
        <Text style={styles.secondary}>{owner.isFirst ? 'Primary owner' : 'Co-owner'}</Text>
      </View>
      {owner.canRemove && !selected && <View style={styles.actionButtons}>
        <Button grouped label="Transfer ownership" onPress={() => { setTransferring(true); setSelected(owner); }} styles={styles} theme={theme} />
        <Button grouped label="Remove" danger onPress={() => { setTransferring(false); setSelected(owner); }} styles={styles} theme={theme} />
      </View>}
    </View>)}
    {selected && <View style={styles.actionForm}>
      <Text style={styles.itemTitle}>{transferring ? 'Transfer ownership to ' + selected.name + '?' : 'Remove ' + selected.name + '?'}</Text>
      <Text style={styles.secondary}>{transferring ? 'They can manage owners and firmware. You stay paired as a co-owner.'
        : 'This removes their Cloud access. To revoke saved Direct and Bluetooth access, reset ownership on the board and pair it again.'}</Text>
      <View style={styles.actionButtons}>
        <Button grouped label="Cancel" disabled={removing} onPress={() => setSelected(null)} styles={styles} theme={theme} />
        <Button grouped label={removing ? 'Saving…' : transferring ? 'Confirm transfer' : 'Remove owner'} disabled={removing}
          danger={!transferring} primary={transferring} onPress={remove} styles={styles} theme={theme} />
      </View>
    </View>}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    {!owners && error && <Button label="Retry" onPress={() => setRetry(value => value + 1)} styles={styles} theme={theme} centered />}
  </>;
}

type FirmwareSelection = { version: string; mode?: 'restore' };
type FirmwareJob = NonNullable<DeviceFirmwareStatus['job']>;

function firmwareVersionParts(version: string | null | undefined) {
  return version?.match(/^(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/)?.slice(1).map(Number);
}

function FirmwareRestorePicker({ deviceId, foreground, onBack, onSelect, theme, styles }: {
  deviceId: string; foreground: boolean; onBack: () => void; onSelect: (version: string) => void;
  theme: DeviceTheme; styles: ThemedStyles;
}) {
  const [releases, setReleases] = useState<DeviceFirmwareReleases | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!foreground) return;
    const controller = new AbortController();
    setReleases(null);
    setError('');
    void fetchDeviceFirmwareReleases(deviceId, controller.signal).then(result => {
      if (!controller.signal.aborted) setReleases(result);
    }, reason => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Could not load firmware versions.');
    });
    return () => controller.abort();
  }, [deviceId, foreground, attempt]);

  const previous = releases?.previousVersion;
  const versions = releases?.versions.filter(version => version !== previous) ?? [];

  return <View testID="firmware-restore-picker" style={styles.actionForm}>
    <Button label="Back to firmware update" onPress={onBack} style={styles.firmwareButton} styles={styles} theme={theme} />
    <Text style={styles.title} accessibilityRole="header">Restore firmware</Text>
    {!releases && !error && <View style={styles.statusRow} accessibilityLiveRegion="polite">
      <ActivityIndicator color={theme.accent} /><Text style={styles.secondary}>Loading firmware versions…</Text>
    </View>}
    {!!error && <>
      <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
      <Button label="Try again" onPress={() => setAttempt(value => value + 1)} style={styles.firmwareButton} styles={styles} theme={theme} />
    </>}
    {previous && <View style={styles.form}>
      <Text style={styles.secondary}>Previous firmware {previous}</Text>
      <DeviceAction icon={RotateCcw} label="Restore previous firmware" onPress={() => onSelect(previous)} styles={styles} theme={theme} />
    </View>}
    {versions.length > 0 && <View style={styles.form}>
      <Text style={styles.fieldLabel} accessibilityRole="header">Choose a version</Text>
      {versions.map(version => <DeviceAction key={version} icon={Download} label={`Firmware ${version}`}
        onPress={() => onSelect(version)} styles={styles} theme={theme} />)}
    </View>}
    {releases && !previous && !versions.length && <Text style={styles.secondary}>No compatible earlier firmware is available.</Text>}
  </View>;
}

function FirmwareUpdateProgress({ job, running, theme, styles }: {
  job: FirmwareJob; running: boolean; theme: DeviceTheme; styles: ThemedStyles;
}) {
  const { progress, state, version } = job;
  const restoring = job.mode === 'restore';
  const stage = progress?.stage;
  const { bytesSent, totalBytes } = progress ?? {};
  const percent = state === 'installed' ? 100
    : running && stage === 'downloading' && typeof bytesSent === 'number' && Number.isSafeInteger(bytesSent) &&
      typeof totalBytes === 'number' && Number.isSafeInteger(totalBytes) && totalBytes > 0 && bytesSent >= 0 && bytesSent < totalBytes
      ? Math.floor(100 * bytesSent / totalBytes) : undefined;
  const indeterminate = running && percent === undefined;
  const reduceMotion = useReducedMotion();
  const [trackWidth, setTrackWidth] = useState(0);
  const [position] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (!indeterminate || reduceMotion || !trackWidth) return;
    position.setValue(0);
    const animation = Animated.loop(Animated.timing(position, {
      toValue: 1, duration: 1250, useNativeDriver: Platform.OS !== 'web', isInteraction: false,
    }));
    animation.start();
    return () => animation.stop();
  }, [indeterminate, position, reduceMotion, trackWidth]);

  const statusText = {
    queued: `Firmware ${version} is waiting for the device.`,
    downloading: stage === 'restarting' ? `Waiting for the device to restart and verify the ${restoring ? 'restore' : 'update'}.`
      : stage === 'waiting' ? `Firmware ${version} is waiting for the device.`
      : stage === 'downloading' ? 'Downloading firmware.' : `Installing firmware ${version}. The device may briefly go offline.`,
    installed: `Firmware ${version} ${restoring ? 'restored' : 'installed'} successfully.`,
    failed: `Firmware ${version} could not be ${restoring ? 'restored' : 'installed'}. Check the device’s internet connection and try again.`,
    rolled_back: `Firmware ${version} failed its startup check. The device restored its previous firmware.`,
    expired: `The request to install firmware ${version} expired. Check that the device is online and try again.`,
  }[state];
  const stageIndex = stage === 'restarting' ? 2 : stage === 'downloading' ? 1 : 0;
  const good = state === 'installed';
  const bad = !running && !good;
  const failure = state === 'expired' ? 'Request expired' : state === 'rolled_back' ? 'Previous firmware restored' : 'Installation failed';
  const label = good ? (restoring ? 'Restore complete' : 'Update complete') : bad ? failure :
    restoring ? 'Restoring firmware' : 'Updating firmware';

  const StatusIcon = good ? CircleCheck : bad ? CircleAlert : restoring ? RotateCcw : Download;

  return <View style={styles.firmwareProgress}>
    <View style={styles.firmwareProgressLabel}>
      <View style={styles.firmwareLabel}>
        <StatusIcon size={19} color={bad ? theme.danger : good ? theme.success : theme.info} aria-hidden />
        <Text style={[styles.itemTitle, styles.firmwareLabelText, good && { color: theme.success }, bad && styles.error]}>{label}</Text>
      </View>
      {running && percent !== undefined && <Text style={styles.fieldLabel}>{percent}%</Text>}
    </View>
    <View style={styles.firmwareProgressLabel}>
      <Text style={[styles.secondary, styles.firmwareProgressText]} accessibilityLiveRegion="polite">{statusText}</Text>
    </View>
    {running && <View testID="firmware-progress-bar" accessibilityRole="progressbar"
      accessibilityLabel="Firmware update progress" accessibilityValue={percent === undefined ? { text: statusText } : { min: 0, max: 100, now: percent }}
      aria-valuemin={percent === undefined ? undefined : 0} aria-valuemax={percent === undefined ? undefined : 100}
      aria-valuenow={percent} aria-valuetext={percent === undefined ? statusText : undefined}
      onLayout={event => setTrackWidth(event.nativeEvent.layout.width)} style={styles.firmwareProgressTrack}>
      {percent === undefined ? indeterminate && !reduceMotion && <Animated.View style={[styles.firmwareProgressFill, {
        width: trackWidth * 0.28,
        transform: [{ translateX: position.interpolate({ inputRange: [0, 1], outputRange: [-trackWidth * 0.28, trackWidth] }) }],
      }]} /> : <View style={[styles.firmwareProgressFill, { width: `${percent}%` }]} />}
    </View>}
    {running && <View style={styles.firmwareSteps}>
      {['Waiting', 'Download', 'Install & verify'].map((step, index) => <View key={step} style={styles.firmwareStep}>
        <View style={[styles.firmwareStepDot, { backgroundColor: index <= stageIndex ? theme.info : theme.borderStrong }]} />
        <Text style={index === stageIndex ? styles.fieldLabel : styles.secondary}>{step}</Text>
      </View>)}
    </View>}
  </View>;
}

function FirmwareReleaseNotes({ version, notes, theme, styles }: {
  version: string; notes: string[]; theme: DeviceTheme; styles: ThemedStyles;
}) {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? notes : notes.slice(0, 3);
  return <View testID="firmware-release-notes" style={styles.firmwareNotes}>
    <Text role="heading" aria-level={2} style={styles.title}>What’s new in {version}</Text>
    {visible.length ? <View role="list" style={styles.firmwareNotesList}>
      {visible.map((note, index) => <View key={index} role="listitem" style={styles.firmwareNote}>
        <View aria-hidden style={styles.firmwareNoteDot} />
        <Text style={styles.firmwareNoteCopy}>{note}</Text>
      </View>)}
    </View> : <Text style={styles.secondary}>Release notes aren’t available for this update.</Text>}
    {notes.length > 3 && <PressableScale accessibilityRole="button" accessibilityState={{ expanded }}
      onPress={() => setExpanded(value => !value)} style={styles.firmwareNotesToggle}>
      <Text style={styles.actionText}>{expanded ? 'Show fewer changes' : 'Show all ' + notes.length + ' changes'}</Text>
      <ChevronRight size={16} color={theme.accent} aria-hidden style={{ transform: [{ rotate: expanded ? '-90deg' : '90deg' }] }} />
    </PressableScale>}
  </View>;
}

function FirmwareUpdatePanel({ device, ownerUid, theme, styles }: {
  device: OwnedDevice; ownerUid: string; theme: DeviceTheme; styles: ThemedStyles;
}) {
  const { deviceId, ownershipEpoch, name } = device;
  const [foreground, setForeground] = useState(() => !AppState.currentState || AppState.currentState === 'active');
  const [status, setStatus] = useState<DeviceFirmwareStatus | null>(null);
  const [revision, setRevision] = useState(0);
  const [checking, setChecking] = useState(true);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [selection, setSelection] = useState<FirmwareSelection | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [checkError, setCheckError] = useState('');
  const [installError, setInstallError] = useState('');
  const installRequest = useRef<AbortController | null>(null);
  const watchingUpdate = useRef(false);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => setForeground(state === 'active'));
    const browser = Platform.OS === 'web' && typeof window !== 'undefined' ? window : null;
    const checkOnFocus = () => {
      if (watchingUpdate.current) setRevision(value => value + 1);
    };
    browser?.addEventListener('focus', checkOnFocus);
    return () => {
      subscription.remove();
      browser?.removeEventListener('focus', checkOnFocus);
      installRequest.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!foreground || submitting) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let readinessChecks = 0;

    async function check() {
      let delay = 2_500;
      try {
        const next = await fetchDeviceFirmware(deviceId, controller.signal);
        if (controller.signal.aborted) return;
        const inProgress = next.job?.state === 'queued' || next.job?.state === 'downloading';
        // The boot report can arrive before the first ready telemetry sample.
        const waitingForReadiness = next.job?.state === 'installed' && next.canUpdate && !next.ready && readinessChecks < 6;
        if (waitingForReadiness) {
          readinessChecks += 1;
          delay = 5_000;
        }
        watchingUpdate.current = inProgress || waitingForReadiness;
        setStatus(next);
        setCheckError('');
        if (inProgress) {
          setInstallError('');
          setRestoreOpen(false);
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        if ([401, 403, 404].includes((error as { status?: number })?.status ?? 0)) {
          watchingUpdate.current = false;
          setStatus(null);
        }
        delay = 30_000;
        setCheckError(error instanceof Error ? error.message : 'Could not check firmware. Try again.');
      } finally {
        if (!controller.signal.aborted) {
          setChecking(false);
          if (watchingUpdate.current) timer = setTimeout(check, delay);
        }
      }
    }

    setChecking(true);
    void check();
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [deviceId, revision, foreground, submitting]);

  const job = status?.job;
  const running = job?.state === 'queued' || job?.state === 'downloading';
  const canRequestUpdate = !!status?.ready && status.canUpdate && !running && !checkError;
  const canRestore = canRequestUpdate && status.canRestore === true;
  const availableVersion = status?.availableVersion;
  const versionParts = firmwareVersionParts(status?.currentVersion);
  const usbRequired = !status?.ready && !!versionParts && (versionParts[0] < 3 ||
    (versionParts[0] === 3 && (versionParts[1] < 2 || (versionParts[1] === 2 && versionParts[2] < 7))));
  const confirmation = selection && (selection.mode === 'restore' ? canRestore
    : canRequestUpdate && selection.version === availableVersion) ? selection : null;
  const restoring = confirmation?.mode === 'restore';
  const inRestoreFlow = restoreOpen && canRestore;
  const choosingRestore = inRestoreFlow && !confirmation;
  const notes = Array.isArray(status?.releaseNotes)
    ? status.releaseNotes.filter(note => typeof note === 'string' && note.trim().length > 0).map(note => note.trim())
    : [];
  // Only attach notes to a version the API has identified. Restore and active jobs may target another release.
  const notesVersion = canRequestUpdate && !inRestoreFlow && !confirmation
    ? availableVersion ?? (notes.length ? status.currentVersion : null) : null;
  const canCheckAgain = !running && (!!checkError || !!status?.canUpdate && !usbRequired);
  const showActions = !confirmation && !inRestoreFlow && (canCheckAgain || (canRequestUpdate && !!availableVersion));
  const showStatus = !!(notesVersion || (job && (!confirmation || restoring)) || (checking && !status) || checkError ||
    (installError && !inRestoreFlow) || (status && (!status.ready && !running || !status.canUpdate)));

  async function install() {
    if (!confirmation || installRequest.current || checking) return;
    const directory = useDeviceDirectory.getState();
    if (directory.uid !== ownerUid || !directory.devices.some(item => item.deviceId === deviceId && item.ownershipEpoch === ownershipEpoch)) return;
    const controller = new AbortController();
    installRequest.current = controller;
    setSubmitting(true);
    setInstallError('');
    try {
      const next = await installDeviceFirmware(deviceId, confirmation.version, ownershipEpoch,
        { signal: controller.signal, mode: confirmation.mode });
      if (!controller.signal.aborted) {
        watchingUpdate.current = next.job?.state === 'queued' || next.job?.state === 'downloading';
        setStatus(next);
        setRestoreOpen(false);
      }
    } catch (error) {
      if (!controller.signal.aborted) setInstallError(error instanceof Error ? error.message : 'Could not start the firmware request.');
    } finally {
      installRequest.current = null;
      if (!controller.signal.aborted) {
        setSelection(null);
        setSubmitting(false);
      }
    }
  }

  const checkedForUpdate = status?.ready && status.canUpdate && !running && !checking && !checkError;
  const availabilityLabel = running ? 'In progress' : availableVersion ?? (checking ? 'Checking…' :
    checkedForUpdate ? 'No update available' : status?.canUpdate === false ? 'Owner access required' : 'Unavailable');
  const AvailableIcon = running ? Clock : availableVersion ? Download : checkedForUpdate ? CircleCheck : Info;
  const availabilityColor = running || availableVersion ? theme.info : theme.textSecondary;
  const confirmationCard = confirmation && <View style={styles.actionForm}>
    <Text style={styles.itemTitle}>{restoring ? 'Restore' : 'Install'} firmware {confirmation.version} on {name}?</Text>
    <Text style={styles.secondary}>Keep the device powered and connected while it downloads, restarts, and verifies the firmware.</Text>
    {restoring && <Text style={styles.secondary}>Your pairing and calibration settings are kept.</Text>}
    <View style={styles.actionButtons}>
      <Button grouped label="Cancel" onPress={() => setSelection(null)} disabled={submitting} style={styles.firmwareButton} theme={theme} styles={styles} />
      <Button grouped label={restoring ? (submitting ? 'Starting restore…' : 'Start restore') : (submitting ? 'Starting update…' : 'Start update')}
        onPress={install} disabled={checking || submitting} style={styles.firmwareButton} primary theme={theme} styles={styles} />
    </View>
  </View>;

  return <View style={styles.actionForm} testID="device-firmware-update">
    <View style={styles.card}>
      {status && <View style={styles.firmwareVersions} testID="firmware-version-summary">
        <View style={styles.firmwareVersion}>
          <Cpu size={20} color={theme.info} aria-hidden />
          <Text style={styles.secondary}>Installed version</Text>
          <Text style={styles.firmwareVersionNumber}>{status.currentVersion ?? 'Unknown'}</Text>
        </View>
        <View style={styles.firmwareVersion}>
          <AvailableIcon size={20} color={availabilityColor} aria-hidden />
          <Text style={styles.secondary}>Available update</Text>
          <Text style={[styles.firmwareVersionNumber, { color: availabilityColor }]}>{availabilityLabel}</Text>
        </View>
      </View>}
      {(showStatus || showActions || (confirmation && !restoring)) && <View style={status && styles.firmwareDivider} testID="firmware-workflow">
        {(showStatus || showActions) && <View style={styles.firmwareRow}>
          {showStatus && <View style={styles.firmwareStatus}>
            {job && (!confirmation || restoring) && <FirmwareUpdateProgress job={job} running={running} theme={theme} styles={styles} />}
            {checking && !status && <View style={styles.statusRow} accessibilityLiveRegion="polite">
              <ActivityIndicator color={theme.info} /><Text style={styles.secondary}>Checking firmware…</Text>
            </View>}
            {!!checkError && <Text accessibilityRole="alert" style={styles.error}>{checkError}</Text>}
            {!!installError && !inRestoreFlow && <Text accessibilityRole="alert" style={styles.error}>{installError}</Text>}
            {status && !status.ready && !running && <Text style={styles.secondary}>{usbRequired
              ? 'Install the update-enabled firmware over USB once to enable future wireless updates.'
              : 'Waiting for the device to report wireless update support. Connect it to the internet, then check again.'}</Text>}
            {status && !status.canUpdate && <Text style={styles.secondary}>Only the primary owner can install firmware updates.</Text>}
            {notesVersion && <FirmwareReleaseNotes key={notesVersion} version={notesVersion} notes={notes} theme={theme} styles={styles} />}
          </View>}
          {showActions && <View style={styles.firmwareControls}>
            {canRequestUpdate && availableVersion && <Button stretch style={styles.firmwareButton} label="Update firmware" icon={Download} primary disabled={checking || submitting}
              onPress={() => { setInstallError(''); setSelection({ version: availableVersion }); }} theme={theme} styles={styles} />}
            {canCheckAgain && <Button stretch style={styles.firmwareButton} label={checking ? 'Checking…' : 'Check again'} icon={RefreshCw} onPress={() => {
              setSelection(null);
              setCheckError('');
              setInstallError('');
              setRevision(value => value + 1);
            }} disabled={checking || submitting} theme={theme} styles={styles} />}
          </View>}
        </View>}
        {!restoring && confirmationCard}
      </View>}
    </View>
    {canRestore && <View style={styles.card} testID="firmware-recovery">
      {installError && restoreOpen && <Text accessibilityRole="alert" style={styles.error}>{installError}</Text>}
      {restoring ? confirmationCard : choosingRestore ? <FirmwareRestorePicker
        deviceId={deviceId} foreground={foreground} theme={theme} styles={styles}
        onBack={() => { setRestoreOpen(false); setInstallError(''); }}
        onSelect={version => { setInstallError(''); setSelection({ version, mode: 'restore' }); }} /> :
        <View style={styles.firmwareRow}>
          <View style={styles.recoveryDetails}>
            <View style={styles.recoveryIcon}><RotateCcw size={22} color={theme.warningDark} aria-hidden /></View>
            <View style={styles.itemCopy}>
              <Text role="heading" aria-level={2} style={styles.title}>Firmware recovery</Text>
              <Text style={styles.secondary}>Choose an earlier version if an update causes problems.</Text>
              <Text style={styles.secondary}>Your pairing and calibration settings stay saved.</Text>
            </View>
          </View>
          <View style={styles.firmwareControls}>
            <Button stretch style={styles.firmwareButton} label="Restore firmware" icon={RotateCcw} disabled={checking || submitting || !!confirmation}
              onPress={() => { setInstallError(''); setRestoreOpen(true); }} theme={theme} styles={styles} />
          </View>
        </View>}
    </View>}
  </View>;
}

function DeviceAction({ icon: Icon, label, onPress, styles, theme, disabled, danger }: {
  icon: typeof Cpu; label: string; onPress: () => void; styles: ThemedStyles; theme: DeviceTheme;
  disabled?: boolean; danger?: boolean;
}) {
  return <PressableScale accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled}
    onPress={onPress} style={[styles.actionRow, disabled && styles.disabled]}>
    <Icon size={19} color={danger ? theme.danger : theme.primary} />
    <Text style={[styles.actionRowText, danger && styles.error]}>{label}</Text>
    <ChevronRight size={16} color={theme.textSecondary} />
  </PressableScale>;
}

function PairedDeviceStatus({ device, direct, recentJoin, localVerified, cloudStatus, styles, theme }: {
  device: OwnedDevice; direct: boolean; recentJoin?: boolean; localVerified?: boolean;
  cloudStatus: 'checking' | 'online' | 'offline'; styles: ThemedStyles; theme: DeviceTheme;
}) {
  const { deviceId, ownershipEpoch } = device;
  const uid = useDeviceDirectory(state => state.activeDeviceId === deviceId ? state.uid : null);
  const farmer = useAppStore(state => state.user?.role === 'farmer' && state.user.id === uid);
  const bluetooth = useBluetoothMode(link => farmer && link.phase === 'connected' && link.uid === uid &&
    link.deviceId === deviceId && link.ownershipEpoch === ownershipEpoch);
  const { localAvailable, cloudAvailable, loading, error, switchingTo } = useSensorData(managedSetId(deviceId));
  if (bluetooth) return <Text accessibilityLiveRegion="polite" style={[styles.secondary, { color: theme.info }]}>Pairing · Bluetooth</Text>;
  if (switchingTo) return <Text accessibilityLiveRegion="polite" style={styles.secondary}>Switching…</Text>;
  const status = localAvailable || cloudAvailable ? 'online' : !direct ? cloudStatus : loading || !error ? 'checking' : 'offline';
  if (localVerified && status !== 'online') return <Text accessibilityLiveRegion="polite" style={[styles.secondary, { color: theme.success }]}>Local Wi-Fi</Text>;
  if (recentJoin && status !== 'online') return <Text accessibilityLiveRegion="polite" style={[styles.secondary, { color: theme.info }]}>Wi-Fi joined · Waiting for readings</Text>;
  return <DeviceStatus status={status} styles={styles} theme={theme} />;
}

function SensorHardwarePanel({ device, styles, theme, busy, onOpenSettings }: {
  device: OwnedDevice; styles: ThemedStyles; theme: DeviceTheme; busy: boolean; onOpenSettings?: () => void;
}) {
  const { current, stale, loading } = useSensorData(managedSetId(device.deviceId));
  const report = current?.deviceId === device.deviceId && (!device.hardwareId || current.hardwareId === device.hardwareId) ? current : null;
  const sampledAt = report?.lastSensorTimestamp ? new Date(report.lastSensorTimestamp) : null;
  const lastSample = sampledAt && Number.isFinite(sampledAt.getTime())
    ? sampledAt.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : null;
  const reportLabel = !report ? loading ? 'Waiting for a report from this board…' : 'This board hasn’t reported its sensor switches.'
    : stale ? (lastSample ? `Last reported ${lastSample}` : 'Showing the last report from this board.')
      : report.source === 'local' ? 'Reported by your board over Direct' : 'Reported by your board over Cloud';
  const intervals = [
    { label: 'Sensor read interval', value: report?.readIntervalMs, Icon: Clock },
    { label: 'Cloud upload interval', value: report?.uploadIntervalMs, Icon: CloudUpload },
  ];

  return <View testID="device-sensor-hardware" style={styles.hardwareLayout}>
    <View style={styles.hardwareSensors}>
      <Text role="heading" aria-level={2} style={styles.title}>Hardware switches</Text>
      <Text accessibilityLiveRegion="polite" style={styles.secondary}>{reportLabel}</Text>
      <View style={styles.optionList}>
        {hardwareSensors.map(input => {
          const { Icon, metric, label } = input;
          const status = readSensorHardware(report, metric, stale);
          const detail = 'detail' in input ? input.detail : null;
          const flag = status.quality && hardwareQualityLabel[status.quality];
          const color = status.quality === 'fault' ? theme.danger : status.state === 'on' ? theme.accent : theme.textSecondary;
          return <View key={metric} testID={`device-hardware-${metric}`} style={styles.hardwareSensorRow}>
            <Icon size={19} color={theme.accent} aria-hidden />
            <View style={styles.itemCopy}>
              <Text style={styles.itemTitle}>{label}</Text>
              {detail && <Text style={styles.secondary}>{detail}</Text>}
            </View>
            <View style={styles.hardwareState}>
              <Text style={[styles.hardwareStateLabel, { color }]}>{status.label}</Text>
              {!!flag && <Text style={styles.hardwareStateDetail}>{flag}</Text>}
            </View>
          </View>;
        })}
      </View>
    </View>
    <View style={styles.hardwareTiming}>
      <Text role="heading" aria-level={2} style={styles.title}>Board timing</Text>
      <View style={styles.optionList}>
        {intervals.map(({ label, value, Icon }) => <View key={label} style={styles.hardwareSensorRow}>
          <Icon size={19} color={theme.info} aria-hidden />
          <View style={styles.itemCopy}>
            <Text style={styles.secondary}>{label}</Text>
            <Text style={styles.itemTitle}>{boardIntervalLabel(value)}</Text>
          </View>
        </View>)}
      </View>
      <Text style={styles.secondary}>Connect to the board’s Wi-Fi network and open System Settings in Web Doctor to change hardware or timing.</Text>
      {onOpenSettings && <Button label={busy ? 'Opening Web Doctor…' : 'Edit in Web Doctor'} icon={ExternalLink} onPress={onOpenSettings}
        centered disabled={busy} theme={theme} styles={styles} />}
    </View>
  </View>;
}

function boardIntervalLabel(interval?: number) {
  if (!Number.isFinite(interval) || interval === undefined || interval <= 0) return 'Not reported';
  return interval < 1000 ? `${interval} ms` : `${interval / 1000} s`;
}

function DeviceStatus({ status, styles, theme }: { status: 'checking' | 'online' | 'offline'; styles: ThemedStyles; theme: DeviceTheme }) {
  if (status === 'checking') return null;
  const color = status === 'online' ? theme.success : theme.danger;
  return <View style={[styles.statusDotRow, styles.statusBadge]}>
    <View style={[styles.statusDot, { backgroundColor: color }]} />
    <Text style={[styles.secondary, { color }]}>{status === 'online' ? 'Online' : 'Offline'}</Text>
  </View>;
}

const inlineActions = { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm } as const;
const stackedActions = { flexDirection: 'column', gap: spacing.sm } as const;

const createStyles = (theme: ReturnType<typeof useThemeColors>, wide: boolean, compact: boolean, stackActions: boolean, firmwareInline: boolean) => StyleSheet.create({
  noticeHost: { position: 'relative', minWidth: 0 },
  section: { gap: spacing.lg },
  wideWorkspace: { flexDirection: 'row', alignItems: 'flex-start' },
  card: { backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.xl,
    padding: wide ? spacing.lg : spacing.md, gap: spacing.md },
  pairingCard: { gap: wide ? spacing.md : compact ? spacing.md : spacing.lg, padding: compact ? spacing.md : spacing.lg },
  pairingAction: { minWidth: 152 },
  widePairingCard: { width: '38%', maxWidth: 450, minWidth: 280 },
  mainPairingCard: { flex: 1, minWidth: 0 },
  pairedSection: { gap: spacing.md },
  pairedCard: { minWidth: 0, padding: spacing.lg, backgroundColor: theme.surface,
    borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.xl },
  widePairedSection: { flex: 1 },
  headerMain: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minWidth: 0 },
  pairedHeader: { minHeight: 36 },
  pairingHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  iconTile: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: borderRadius.md, backgroundColor: theme.activeTint },
  title: { ...typography.h3, color: theme.text, flexShrink: 1 },
  overviewTitle: { ...typography.h2, color: theme.text, flexShrink: 1 },
  secondary: { ...typography.bodySmall, color: theme.textSecondary },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  statusDotRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  statusBadge: { alignSelf: 'flex-start', borderRadius: borderRadius.full, backgroundColor: theme.activeTint,
    paddingVertical: spacing.xs, paddingHorizontal: spacing.sm },
  statusDot: { width: 6, height: 6, borderRadius: borderRadius.full },
  itemTitle: { ...typography.body, color: theme.text, fontWeight: '700' },
  itemCopy: { flex: 1, minWidth: 0, gap: spacing.xs },
  optionList: { gap: spacing.sm },
  optionCard: { minHeight: 58, paddingVertical: spacing.sm, paddingHorizontal: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.surface, borderRadius: borderRadius.lg },
  deviceGrid: { gap: spacing.md },
  deviceCard: { padding: spacing.md, gap: spacing.md, backgroundColor: theme.surface, borderColor: theme.border,
    borderWidth: 1, borderRadius: borderRadius.lg },
  wideDeviceCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: theme.surfaceMuted },
  deviceSummary: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minWidth: 0 },
  wideDeviceSummary: { flex: 1 },
  deviceNameRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
  deviceName: { ...typography.h3, color: theme.text, flexShrink: 1 },
  cropLabel: { ...typography.caption, color: theme.textSecondary, fontWeight: '700' },
  cropName: { ...typography.bodySmall, color: theme.text },
  viewDeviceAction: { alignSelf: 'center', flexShrink: 0, backgroundColor: theme.surface },
  countBadge: { minWidth: 26, minHeight: 24, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.xs,
    borderRadius: borderRadius.md, backgroundColor: theme.activeTint },
  emptyDevices: { flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    padding: spacing.md, borderRadius: borderRadius.lg, backgroundColor: theme.highlight },
  emptyDeviceIcon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center',
    backgroundColor: theme.activeTint, borderRadius: borderRadius.md },
  pairingCopy: { ...typography.body, color: theme.textSecondary },
  browserSetup: { gap: spacing.md },
  browserSteps: { gap: compact ? spacing.sm : spacing.md },
  browserStepsInset: { padding: spacing.md, borderRadius: borderRadius.lg,
    backgroundColor: theme.highlight },
  guideStepCopy: { flex: 1, minWidth: 0, gap: spacing.xs },
  guideStepTitle: { ...typography.h4, color: theme.text },
  pairingGuide: { flexDirection: 'row', alignItems: 'center', flexGrow: 1, gap: spacing.lg, paddingVertical: spacing.sm },
  pairingPhone: { width: 68, height: 112, alignItems: 'center', justifyContent: 'center', gap: spacing.sm,
    borderColor: theme.primary, borderWidth: 2, borderRadius: borderRadius.lg, backgroundColor: theme.surface },
  pairingPhoneSpeaker: { position: 'absolute', top: 5, height: 2, width: 15, borderRadius: borderRadius.full, backgroundColor: theme.primary },
  pairingPhonePlus: { borderRadius: borderRadius.full, padding: 2, borderWidth: 1, borderColor: theme.primary },
  phoneBluetooth: { position: 'absolute', top: 12, right: -12, width: 28, height: 28, alignItems: 'center', justifyContent: 'center',
    borderRadius: borderRadius.full, backgroundColor: theme.primary },
  phoneBluetoothPulse: { ...StyleSheet.absoluteFill, borderRadius: borderRadius.full, borderWidth: 1.5,
    borderColor: theme.primary },
  pairingInstructions: { flex: 1, minWidth: 0, gap: spacing.sm },
  pairingStep: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  pairingStepLabel: { ...typography.bodySmall, color: theme.text, flex: 1, alignSelf: 'center' },
  stepEmphasis: { fontWeight: '700' },
  stepNumber: { width: 28, height: 28, flexShrink: 0, borderRadius: borderRadius.full, alignItems: 'center', justifyContent: 'center',
    backgroundColor: theme.activeTint },
  stepText: { ...typography.caption, color: theme.accent, fontWeight: '700' },
  cropDetail: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minWidth: 0 },
  wideCropDetail: { flexDirection: 'column', alignItems: 'stretch' },
  wideDetailSummary: { width: '32%' },
  cropSummary: { minWidth: 0, flexGrow: 1, flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  cropSummaryCopy: { minWidth: 0, flex: 1, gap: spacing.xs },
  cropStatus: { flexShrink: 1, maxWidth: '50%' },
  detailMenu: { flex: 1, minWidth: 0, gap: spacing.sm },
  setupStage: { gap: spacing.md },
  scanHelp: { ...typography.bodySmall, color: theme.textSecondary, textAlign: 'center' },
  subpanel: { gap: spacing.md, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: theme.border },
  actions: stackActions ? stackedActions : inlineActions,
  centeredActions: { ...(stackActions ? stackedActions : inlineActions), justifyContent: 'center' },
  action: { minHeight: 44, maxWidth: '100%', alignSelf: 'flex-start', flexShrink: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.md },
  groupedAction: { alignSelf: stackActions ? 'stretch' : 'flex-start' },
  fullAction: { alignSelf: 'stretch' },
  centeredAction: { alignSelf: 'center' },
  actionText: { ...typography.bodySmall, ...buttonLabelAlignment, flexShrink: 1, color: theme.accent, fontWeight: '700' },
  primaryAction: { paddingHorizontal: spacing.md, borderColor: theme.primary, backgroundColor: theme.primary },
  primaryActionText: { color: theme.adapt('#151515', '#FFFFFF') },
  disabled: { opacity: 0.5 },
  actionRow: { minHeight: 56, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, flexDirection: 'row', alignItems: 'center',
    gap: spacing.md, backgroundColor: theme.surfaceLight, borderRadius: borderRadius.md, borderWidth: 1, borderColor: theme.border },
  actionRowText: { ...typography.body, color: theme.text, fontWeight: '600', flex: 1 },
  pairingTrack: { width: 46, height: 26, padding: 3, borderRadius: 13, borderWidth: 1, justifyContent: 'center', backgroundColor: theme.surfaceMuted },
  pairingThumb: { width: 18, height: 18, borderRadius: 9 },
  actionForm: { gap: spacing.md },
  actionButtons: { ...(stackActions ? stackedActions : inlineActions), justifyContent: 'flex-end' },
  ownerRow: stackActions ? { flexDirection: 'column', alignItems: 'stretch', gap: spacing.sm } : {},
  ownerCopy: { flexGrow: 1, flexShrink: 1, minWidth: 0, gap: spacing.xs },
  firmwareNotes: { gap: spacing.sm, maxWidth: 740, minWidth: 0 },
  firmwareNotesList: { gap: spacing.sm },
  firmwareNote: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  firmwareNoteDot: { marginTop: 8, width: 6, height: 6, borderRadius: 3, backgroundColor: theme.info },
  firmwareNoteCopy: { ...typography.body, color: theme.text, flex: 1, minWidth: 0 },
  firmwareNotesToggle: { minHeight: 44, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  firmwareProgress: { gap: spacing.sm },
  connectionWorkspace: { width: '100%', maxWidth: 820, alignSelf: 'center' },
  hardwareLayout: { flexDirection: stackActions ? 'column' : 'row', gap: spacing.lg },
  hardwareSensors: { flex: stackActions ? undefined : 1.35, minWidth: 0, gap: spacing.sm },
  hardwareTiming: { flex: stackActions ? undefined : 1, minWidth: 0, gap: spacing.sm },
  hardwareSensorRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    padding: spacing.sm, backgroundColor: theme.surfaceLight, borderRadius: borderRadius.md },
  hardwareState: { flexShrink: 1, minWidth: 0, maxWidth: '42%', alignItems: 'flex-end', gap: 2 },
  hardwareStateLabel: { ...typography.bodySmall, fontWeight: '700', textAlign: 'right' },
  hardwareStateDetail: { ...typography.caption, color: theme.textSecondary, textAlign: 'right' },
  networkSummary: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    padding: spacing.md, borderRadius: borderRadius.lg, backgroundColor: theme.surfaceLight },
  networkIdentity: { flex: 1, minWidth: 0, flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  networkRefresh: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 1,
    borderColor: theme.borderStrong, borderRadius: borderRadius.md },
  recoveryDetails: { flexGrow: 1, flexShrink: 1, minWidth: 0, flexDirection: 'row', gap: spacing.md, alignItems: 'center' },
  recoveryIcon: { width: 52, height: 52, flexShrink: 0, alignItems: 'center', justifyContent: 'center',
    backgroundColor: theme.surfaceLight, borderRadius: borderRadius.lg },
  firmwareWorkspace: { width: '100%', maxWidth: 1160, alignSelf: 'center' },
  firmwareVersions: { flexDirection: 'row', gap: spacing.sm },
  firmwareVersion: { flex: 1, minWidth: 0, padding: compact ? spacing.sm : spacing.md, gap: spacing.xs,
    backgroundColor: theme.surfaceLight, borderRadius: borderRadius.md },
  firmwareLabel: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  firmwareLabelText: { flexShrink: 1 },
  firmwareVersionNumber: { ...typography.h3, fontWeight: '700', color: theme.text },
  firmwareNotice: { padding: spacing.md, borderColor: theme.border, borderWidth: 1, borderRadius: borderRadius.md },
  firmwareDivider: { gap: spacing.md, borderTopColor: theme.border, borderTopWidth: 1, paddingTop: spacing.md },
  firmwareRow: { flexDirection: firmwareInline ? 'row' : 'column', alignItems: firmwareInline ? 'center' : 'stretch',
    justifyContent: 'flex-end', gap: spacing.md },
  firmwareStatus: { flexGrow: 1, flexShrink: 1, minWidth: 0, gap: spacing.sm },
  firmwareControls: { width: firmwareInline ? 176 : '100%', flexShrink: 0, gap: spacing.sm },
  firmwareButton: { minHeight: 48 },
  firmwareSteps: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.md },
  firmwareStep: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  firmwareStepDot: { borderRadius: 4, width: 8, height: 8 },
  firmwareProgressLabel: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  firmwareProgressText: { flex: 1 },
  firmwareProgressTrack: { height: 8, borderRadius: 4, backgroundColor: theme.border, overflow: 'hidden' },
  firmwareProgressFill: { height: '100%', borderRadius: 4, backgroundColor: theme.info },
  form: { gap: spacing.md },
  field: { gap: spacing.sm },
  fieldLabel: { ...typography.h4, color: theme.text },
  inputRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', borderColor: theme.borderStrong, borderWidth: 1, borderRadius: borderRadius.md },
  input: { ...typography.body, flex: 1, minWidth: 0, minHeight: 46, paddingHorizontal: spacing.sm, color: theme.text },
  iconButton: { height: 44, width: 44, alignItems: 'center', justifyContent: 'center' },
  error: { ...typography.bodySmall, color: theme.danger },
});
