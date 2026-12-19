import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { Activity, ArrowLeft, Camera, ChevronDown, ClipboardList, Download, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react-native';
import * as ImagePicker from 'expo-image-picker';
import { randomUUID } from 'expo-crypto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getCoolifySessionUid } from '../services/coolifyAccount';
import useAppStore from '../store/useAppStore';
import { managedSetId } from '../store/deviceDirectory';
import { useAccountWorkspace } from './AccountWorkspace';
import { useWorkspaceDevices } from '../hooks/useWorkspaceDevices';
import { useWorkspaceTelemetry } from '../hooks/useWorkspaceTelemetry';
import { createDeviceCycleObservation, deleteDeviceLogDay, harvestDeviceCycle, listAllDeviceCycles, listDeviceCycleLogs, listDeviceCycleObservations, saveLatestDeviceReadings, updateDeviceCycleObservation } from '../services/ownedDevices';
import { readPhotoBase64 } from '../services/logPhotoFiles';
import { PlantLogExportDialog } from './PlantLogExportDialog';
import { plantLogWindow } from '../utils/plantLogWindow';
import { getFarmDateString } from '../utils/plantThresholds';
import { estimateCropStage, getCropStageNames } from '../utils/cropStages';
import { SENSOR_CHANNELS } from '../utils/sensorPreferences';
import { getVisibleSensorKeys, freshness } from '../utils/telemetry';
import useSensorData from '../hooks/useSensorData';
import { borderRadius, buttonLabelAlignment, spacing, typography, useThemeColors } from '../theme/theme';
import PlantEvidenceWorkspace from './PlantEvidenceWorkspace';
import PlantLogsCatalog from './PlantLogsCatalog';
import { PressableScale } from './PressableScale';
import SafeImage from './SafeImage';

const metrics = [
  ['ph', '', 2], ['temperature', '°C', 1], ['tds', 'ppm', 0], ['humidity', '%', 1],
  ['vpd', 'kPa', 2], ['waterLevel', '%', 1], ['lightIntensity', 'lux', 0], ['waterTemp', '°C', 1],
].map(([key, unit, decimals]) => ({ key, unit, decimals, short: key === 'ph' ? 'pH' : key === 'temperature' ? 'Temperature' : SENSOR_CHANNELS[key] }));
const currentDeviceOwner = () => getCoolifySessionUid();
export function DeviceCropWorkspace({ renderCatalog, isDetail = false }) {
  const { view, mode, plantId, deviceId: requestedDeviceId, cycleId: requestedCycleId } = useLocalSearchParams();
  const router = useRouter();
  const focused = useIsFocused();
  const workspace = useAccountWorkspace();
  const actor = useAppStore(state => state.user);
  const uid = workspace?.account.id ?? actor?.id;
  const role = workspace?.account.role ?? actor?.role;
  const actorId = workspace?.actorId ?? actor?.id;
  const sessionMatches = useCallback(() => currentDeviceOwner() === actorId && useAppStore.getState().user?.id === actorId, [actorId]);
  const ownVisibility = useAppStore(state => state.farmerFeatures.sensors);
  const visibility = workspace ? workspace.account.sensors ?? {} : ownVisibility;
  const trendsEnabled = useAppStore(state => state.user?.role === 'admin' || state.farmerFeatures.analytics.enabled);
  const { directory, refresh: refreshDirectory, select: selectDirectoryDevice } = useWorkspaceDevices(workspace, focused);
  const devices = directory.uid === uid ? directory.devices : [];
  const activeDeviceId = directory.uid === uid ? directory.activeDeviceId : null;
  const theme = useThemeColors();
  const { width } = useWindowDimensions();
  const compact = width < 600;
  const styles = useMemo(() => createStyles(theme), [theme]);
  const scrollRef = useRef(null);
  const observationAttempt = useRef(null);
  const [catalog, setCatalog] = useState({ uid: null, items: [], settled: false });
  const [records, setRecords] = useState({ scope: null, days: [], notes: [] });
  const [action, setAction] = useState(null);
  const [editing, setEditing] = useState(null);
  const [period, setPeriod] = useState('7d');
  const [chartDay, setChartDay] = useState(null);
  const [notes, setNotes] = useState('');
  const [stage, setStage] = useState('');
  const [photo, setPhoto] = useState(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [exportScope, setExportScope] = useState(null);
  const [notesRevision, refreshNotes] = useState(0);
  const [syncStatus, setSyncStatus] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [expandedDay, setExpandedDay] = useState(null);
  const [entryDate, setEntryDate] = useState(null);
  const detailedLogs = view === 'logs';
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!focused) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, [focused]);

  const cycles = catalog.uid === uid ? catalog.items : [];
  const catalogLoading = catalog.uid !== uid || !catalog.settled;

  const hasDeviceId = typeof requestedDeviceId === 'string' && requestedDeviceId.length > 0;
  const hasCycleId = typeof requestedCycleId === 'string' && requestedCycleId.length > 0;
  const hasPairedRequest = mode === 'paired' || requestedDeviceId !== undefined || requestedCycleId !== undefined;
  const deviceOnlyDetail = isDetail && hasDeviceId && requestedCycleId === undefined;
  const wantsDetail = (isDetail || hasPairedRequest || view === 'trends');
  const deviceOptions = [...new Map([...cycles.map(cycle => ({
    deviceId: cycle.deviceId, name: cycle.deviceName || cycle.deviceId,
  })), ...devices].map(device => [device.deviceId, device])).values()];
  const selected = hasPairedRequest
    ? deviceOptions.find(device => hasDeviceId && device.deviceId === requestedDeviceId)
    : deviceOptions.find(device => device.deviceId === activeDeviceId) ?? deviceOptions[0];
  const deviceCycles = cycles.filter(cycle => cycle.deviceId === selected?.deviceId);
  const currentDevice = devices.find(device => device.deviceId === selected?.deviceId);
  const cyclesById = new Map(cycles.map(item => [item.id, item]));
  const activeCycles = new Map();
  for (const owned of devices) {
    const current = cyclesById.get(owned.activeCycleId);
    if (current?.deviceId === owned.deviceId && current.ownershipEpoch === owned.ownershipEpoch && current.status === 'active') {
      activeCycles.set(owned.deviceId, current);
    }
  }
  const activeCycleIds = new Set([...activeCycles.values()].map(item => item.id));
  const cycle = hasPairedRequest && !deviceOnlyDetail
    ? deviceCycles.find(cycle => hasCycleId && cycle.id === requestedCycleId)
    : activeCycles.get(selected?.deviceId) ?? (!currentDevice && !deviceOnlyDetail ? deviceCycles[0] : undefined);
  const device = !cycle || cycle.ownershipEpoch === currentDevice?.ownershipEpoch ? currentDevice : undefined;
  const selectedName = device?.name || cycle?.deviceName || selected?.name;
  const isCurrent = cycle?.status === 'active' && device?.activeCycleId === cycle.id;
  const recordScope = wantsDetail && cycle && uid
    ? JSON.stringify([uid, cycle.deviceId, cycle.ownershipEpoch, cycle.id]) : null;
  const currentScope = useRef(recordScope);
  currentScope.current = recordScope;
  useEffect(() => () => { currentScope.current = null; }, []);
  const timeZone = cycle?.timeZone || device?.timeZone || 'Asia/Kolkata';
  const reference = new Date(cycle?.endedAt ?? now);
  const autoStage = cycle && estimateCropStage({
    crop: cycle.crop, plantingDate: cycle.plantingDate,
    date: editing?.dateString || entryDate || getFarmDateString(reference, timeZone),
    expectedDays: cycle.expectedDays,
  });
  const { current, loading, stale: ownStale } = useSensorData(!workspace && device ? managedSetId(device.deviceId) : null);
  const scopedTelemetry = useWorkspaceTelemetry(workspace, device?.deviceId, focused);
  const hardware = workspace ? scopedTelemetry.current : device && current?.deviceId === device.deviceId ? current : null;
  const telemetryLoading = workspace ? scopedTelemetry.loading : loading;
  const stale = workspace ? !hardware || freshness(hardware, now).stale : ownStale;
  const savedKeys = getVisibleSensorKeys(null, visibility);
  const liveKeys = getVisibleSensorKeys(hardware, visibility);

  const refreshCycles = useCallback(async () => {
    if (!uid) return;
    const response = await listAllDeviceCycles(workspace ?? undefined, workspace && hasCycleId ? requestedCycleId : undefined);
    if (!sessionMatches()) return;
    setCatalog({ uid, items: response.cycles, settled: true });
    if (!workspace) void AsyncStorage.setItem('hygrow-crop-cycles:' + uid, JSON.stringify(response.cycles)).catch(() => {});
  }, [uid, workspace, sessionMatches, hasCycleId, requestedCycleId]);

  useEffect(() => {
    if (!uid || !focused) return;
    let active = true;
    let fetched = false;
    const currentAccount = () => active && sessionMatches();
    const cached = workspace ? Promise.resolve() : AsyncStorage.getItem('hygrow-crop-cycles:' + uid).then(value => {
      if (!value || !currentAccount() || fetched) return;
      const items = JSON.parse(value);
      if (Array.isArray(items)) setCatalog({ uid, items, settled: false });
    }).catch(() => {});
    void refreshCycles().then(() => { fetched = true; }).catch(async () => {
      await cached;
      if (currentAccount()) setCatalog(previous => ({ uid, items: previous.uid === uid ? previous.items : [], settled: true }));
    });
    return () => { active = false; };
  }, [uid, focused, refreshCycles, workspace, sessionMatches]);

  useEffect(() => {
    setPeriod('7d');
    setChartDay(null);
    observationAttempt.current = null;
    setAction(null);
    setEditing(null);
    setPhoto(null);
    setError('');
    setDeleteTarget(null);
    setExpandedDay(null);
    setEntryDate(null);
  }, [view, recordScope]);

  useEffect(() => {
    if (!recordScope || !focused) return;
    const cycleId = cycle.id;
    const cache = 'hygrow-cycle-days:' + uid + ':' + cycleId;
    const noteCache = ('hygrow-coolify-cycle-notes:') + uid + ':' + cycleId;
    let active = true;
    let fetched = false;
    const update = change => {
      if (active && sessionMatches()) setRecords(previous => ({
        ...(previous.scope === recordScope ? previous : { scope: recordScope, days: [], notes: [] }), ...change,
      }));
    };
    let notesFetched = false;
    setSyncStatus({ scope: recordScope, loading: true });

    if (!workspace && records.scope !== recordScope) {
      void AsyncStorage.getItem(noteCache).then(value => { if (!notesFetched && value) update({ notes: JSON.parse(value) }); }).catch(() => {});
      void AsyncStorage.getItem(cache).then(value => { if (!fetched && value) update({ days: JSON.parse(value) }); }).catch(() => {});
    }
    const fetchNotes = () => listDeviceCycleObservations(cycle.deviceId, cycleId, workspace ?? undefined).then(({ observations }) => {
      if (!active || !sessionMatches()) return;
      notesFetched = true;
      update({ notes: observations });
      if (!workspace) void AsyncStorage.setItem(noteCache, JSON.stringify(observations)).catch(() => {});
    });
    const fetchDays = () => listDeviceCycleLogs(cycle.deviceId, cycleId, workspace ?? undefined).then(({ logs }) => {
      fetched = true;
      update({ days: logs });
      if (!workspace && active && sessionMatches()) void AsyncStorage.setItem(cache, JSON.stringify(logs)).catch(() => {});
    });
    void Promise.allSettled([fetchDays(), fetchNotes()]).then(results => {
      if (active && sessionMatches()) setSyncStatus({ scope: recordScope,
        error: results.some(result => result.status === 'rejected') });
    });
    const timer = setInterval(() => {
      void Promise.allSettled([fetchDays(), fetchNotes()]);
    }, 30_000);
    return () => { active = false; clearInterval(timer); };
  }, [uid, focused, recordScope, cycle?.id, cycle?.deviceId, cycle?.ownershipEpoch, notesRevision, workspace, sessionMatches]);

  const allLogs = useMemo(() => {
    if (!recordScope || records.scope !== recordScope) return [];
    const days = new Map(records.days.map(day => {
      const targets = Object.entries(cycle.targets ?? {}).filter(([key]) => Number.isFinite(day.readings?.[key]));
      const isOptimal = !cycle.nightTargets && targets.length ? targets.every(([key, target]) =>
        day.readings[key] >= target.min && day.readings[key] <= target.max) : undefined;
      return [day.dateString, {
        ...day, deviceId: cycle.deviceId, id: cycle.id + '-' + day.dateString, sensorSetId: managedSetId(cycle.deviceId),
        photos: [], isOptimal, formattedDate: day.dateString,
      }];
    }));
    const timestamp = observation => typeof observation.timestamp === 'string' ? observation.timestamp : '';
    for (const observation of [...records.notes].sort((a, b) => timestamp(a).localeCompare(timestamp(b)))) {
      const dateString = observation.dateString || timestamp(observation).slice(0, 10);
      if (typeof dateString !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateString)) continue;
      const day = days.get(dateString) ?? {
        id: cycle.id + '-' + dateString, deviceId: cycle.deviceId, sensorSetId: managedSetId(cycle.deviceId), dateString, formattedDate: dateString,
        readings: {}, photos: [],
      };
      if (observation.notes) day.notes = day.notes
        ? day.notes + '\n\n' + observation.notes : observation.notes;
      if (observation.stage && (observation.stageSource !== 'estimated' || !day.stage)) {
        day.stage = observation.stage;
        day.stageSource = observation.stageSource;
        day.stageDay = observation.stageDay;
      }
      if (observation.imageUrl && (!observation.photoExpiresAt || Date.parse(observation.photoExpiresAt) > Date.now())) {
        day.photos.unshift(observation);
      }
      days.set(dateString, day);
    }
    return [...days.values()].sort((a, b) => b.dateString.localeCompare(a.dateString));
  }, [cycle, records, recordScope]);

  function changePanel(value) {
    setError('');
    setAction(previous => previous === value ? null : value);
    if (value === 'harvest') scrollRef.current?.scrollTo({ y: 0, animated: false });
  }

  async function work(task) {
    if (busy) return;
    setBusy(true);
    setError('');
    try { await task(); } catch (error) { setError(error instanceof Error ? error.message : 'Could not complete this action.'); }
    finally { setBusy(false); }
  }

  async function choosePhoto(camera) {
    return work(async () => {
      if (camera && Platform.OS !== 'web' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
        throw new Error('Allow camera access in your phone settings.');
      }
      const options = { mediaTypes: ['images'], quality: 0.7, base64: true };
      const result = await (camera ? ImagePicker.launchCameraAsync(options) : ImagePicker.launchImageLibraryAsync(options));
      if (!result.canceled && result.assets[0]) setPhoto(result.assets[0]);
    });
  }

  function openLog(existing, date = null) {
    observationAttempt.current = null;
    setEditing(existing);
    setEntryDate(date);
    setNotes(existing?.notes ?? '');
    setStage(existing?.stageSource === 'estimated' ? '' : existing?.stage ?? '');
    setPhoto(null);
    setError('');
    setAction('log');
    if (detailedLogs) scrollRef.current?.scrollTo({ y: 0, animated: true });
  }

  function inspectPhoto(log) {
    setEditing(log);
    setError('');
    setAction('photo');
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  }

  function saveLog() {
    return work(async () => {
      if ((!isCurrent && !editing && !entryDate) || !sessionMatches()) throw new Error('Open your active crop to add a log.');
      const text = notes.trim();
      const key = JSON.stringify([recordScope, entryDate, text, stage]);
      if (observationAttempt.current?.key !== key || observationAttempt.current?.photo !== photo) {
        observationAttempt.current = { key, photo, id: randomUUID() };
      }
      const attempt = observationAttempt.current;
      const imageBase64 = photo ? photo.base64 || await readPhotoBase64(photo.uri) : undefined;
      if (!sessionMatches() || currentScope.current !== recordScope || observationAttempt.current !== attempt) return;
      const observation = { notes: text, stage, ...(photo && { imageBase64 }) };
      if (editing) await updateDeviceCycleObservation(cycle.deviceId, cycle.id, editing.id, observation, workspace ?? undefined);
      else await createDeviceCycleObservation(cycle.deviceId, cycle.id, { id: attempt.id, ...observation,
        ...(entryDate && { dateString: entryDate }),
        ...(photo && { permanentPhoto: true }) }, workspace ?? undefined);
      if (!sessionMatches() || currentScope.current !== recordScope || observationAttempt.current !== attempt) return;
      observationAttempt.current = null;
      refreshNotes(revision => revision + 1);
      setAction(null);
      setPhoto(null);
    });
  }

  async function exportRecords(recordsToExport, selection) {
    const { downloadPlantLog } = await import('../services/downloadPlantLog');
    await downloadPlantLog(uid, { id: cycle.id, name: cycle.crop, plantingDate: cycle.plantingDate, timeZone },
      recordsToExport, savedKeys, selection, workspace ?? undefined);
  }

  const actualPeriod = period === 'live' && !isCurrent ? '7d' : period;
  const chartKeys = actualPeriod === 'live' ? liveKeys : savedKeys;
  const visibleMetrics = metrics.filter(metric => chartKeys.includes(metric.key));
  const latestDay = getFarmDateString(reference, timeZone);
  const chartEnd = chartDay && chartDay < latestDay ? chartDay : latestDay;
  const plantingDay = cycle?.plantingDate?.slice(0, 10);
  const chartWindow = plantLogWindow(actualPeriod, chartEnd,
    actualPeriod === '365d' ? allLogs.at(-1)?.dateString ?? plantingDay : plantingDay);
  const chartLogs = chartWindow ? allLogs.filter(day => day.dateString >= chartWindow.from && day.dateString <= chartWindow.to) : [];
  const changePeriod = next => {
    if (next === 'live') setChartDay(null);
    setPeriod(next);
  };
  const anchorChart = day => {
    if (actualPeriod === 'live') setPeriod('7d');
    setChartDay(day && day < latestDay ? day : null);
  };
  const input = (label, value, onChangeText, options = {}) => <TextInput accessibilityLabel={label} placeholder={label}
    placeholderTextColor={theme.textMuted} value={value} onChangeText={onChangeText} style={styles.input} {...options} />;
  const Button = ({ label, onPress, disabled = false, selected, centered, grouped, primary, danger, icon: Icon }) => <PressableScale accessibilityRole="button"
    accessibilityState={selected === undefined ? undefined : { selected }} onPress={onPress} disabled={disabled}
    style={[styles.button, selected && styles.selectedButton, centered && styles.centeredButton,
      grouped && compact && styles.groupedButton, primary && styles.primaryButton, danger && styles.deleteButton, disabled && { opacity: 0.55 }]}>
    {Icon && <Icon size={16} color={danger ? theme.danger : primary ? theme.actionText : theme.accent} />}
    <Text style={[styles.buttonText, primary && styles.primaryButtonText, danger && styles.error]}>{label}</Text>
  </PressableScale>;
  const closePanel = () => { setAction(null); setPhoto(null); };
  const backToCatalog = () => router.navigate('/plants');

  const cropHref = (item, keepView = false) => ({ pathname: '/plant-log', params: {
    mode: 'paired', deviceId: item.deviceId, ...(item.id && { cycleId: item.id }),
    ...(keepView && view === 'trends' && { view }),
  } });
  const showDetailedLogs = () => router.push({ pathname: '/plant-log',
    params: { mode: 'paired', deviceId: cycle.deviceId, cycleId: cycle.id, view: 'logs' } });
  const manageCrop = owned => router.push({ pathname: '/plant-start', params: {
    deviceId: owned.deviceId, ...(owned.activeCycleId && { replaceCycleId: owned.activeCycleId }),
  } });
  const pairDevice = () => router.push('/manage-devices');

  if (!wantsDetail) {
    const growingStage = item => item?.status === 'active' ? estimateCropStage({
      crop: item.crop, plantingDate: item.plantingDate, expectedDays: item.expectedDays,
      date: getFarmDateString(reference, item.timeZone),
    })?.stage : undefined;
    const ownedEntries = devices.map(owned => {
      const current = activeCycles.get(owned.deviceId);
      return {
        key: 'device:' + owned.deviceId,
        name: owned.name,
        cropName: current?.crop || owned.activeCrop,
        stage: growingStage(current),
        status: owned.activeCycleId ? 'Active Crop' : 'No crop assigned',
        device: owned,
      };
    });
    const historyEntries = cycles.filter(item => !activeCycleIds.has(item.id)).map(item => {
      const owned = devices.find(device => device.deviceId === item.deviceId && device.ownershipEpoch === item.ownershipEpoch);
      const stage = growingStage(item);
      return {
        key: 'cycle:' + item.id,
        name: item.crop,
        deviceName: owned?.name || item.deviceName || item.deviceId,
        stage,
        status: item.status === 'harvested' ? 'Harvested' : item.status === 'ended' ? 'Ended' : stage ? undefined : 'Growing',
        cycle: item,
      };
    });
    const live = hardware && !stale;
    const devicesCard = { label: 'Devices', value: String(devices.length) };
    const hasRecords = cycles.length > 0 || devices.length > 0;
    const summary = [
      { label: 'Active crops', value: String(devices.filter(owned => owned.activeCycleId).length) },
      devicesCard,
      { label: 'Recorded cycles', value: String(cycles.length) },
    ];
    return renderCatalog({ managedCatalog: {
      crops: [...ownedEntries, ...historyEntries], summary: hasRecords ? summary : [],
      telemetry: devices.length ? { label: live ? 'Live hardware' : 'Waiting for data', live: Boolean(live) } : undefined,
      onOpen: ({ device, cycle }) => router.push(cropHref(cycle ?? activeCycles.get(device?.deviceId) ?? device)),
      onManageCrop: manageCrop,
      emptyMessage: directory.error || (workspace ? 'This farmer has no paired devices or saved crops.' : 'Add a device to start tracking a crop.'),
      emptyAction: !workspace || directory.error ? { label: directory.error ? 'Retry devices' : 'Add device',
        onPress: directory.error ? () => void refreshDirectory(uid) : pairDevice } : undefined,
      addDeviceAction: !workspace && !devices.length && cycles.length && !directory.error ? pairDevice : undefined,
      loading: catalogLoading || (!devices.length && !!directory.loading),
    } });
  }

  if (!selected || (deviceOnlyDetail && !currentDevice) || (hasPairedRequest && !deviceOnlyDetail && !cycle)) {
    if (!hasPairedRequest && !isDetail) return renderCatalog();
    return <PlantLogsCatalog crops={[]} loading={catalogLoading} emptyMessage="This crop log is unavailable."
      footer={<Button label="All plants" onPress={backToCatalog} />} />;
  }

  const logOptions = devices.map(owned => {
    const current = activeCycles.get(owned.deviceId);
    return { id: 'device:' + owned.deviceId, label: owned.name + ' · ' + (current?.crop || owned.activeCrop || 'No crop'),
      selected: current ? cycle?.id === current.id : !cycle && selected.deviceId === owned.deviceId,
      onPress: () => {
        selectDirectoryDevice(owned.deviceId);
        router.replace(cropHref(current ?? owned, true));
      } };
  });
  for (const item of cycles) {
    if (activeCycleIds.has(item.id)) continue;
    const owned = devices.find(owned => owned.deviceId === item.deviceId && owned.ownershipEpoch === item.ownershipEpoch);
    logOptions.push({ id: 'cycle:' + item.id, label: (owned?.name || item.deviceName || item.deviceId) + ' · ' + item.crop,
      detail: (item.status === 'harvested' ? 'Harvested' : 'Earlier cycle') + ' · ' + item.plantingDate,
      selected: cycle?.id === item.id, onPress: () => router.replace(cropHref(item, true)) });
  }

  const controls = <>
    {cycle && !detailedLogs && <Button label="Detailed logs" onPress={showDetailedLogs} />}
    {!cycle && <View style={styles.emptyActions}>
      {device && !device.activeCycleId && <Button label="Choose a crop" onPress={() => manageCrop(device)} disabled={busy} />}
    </View>}
    {role === 'farmer' && cycle?.status === 'harvested' && <View style={styles.card} {...(Platform.OS === 'web' && { dataSet: { hygrowPanel: 'true' } })}>
      <Text accessibilityRole="header" style={styles.heading}>Harvest recorded</Text>
      <Button label="Add harvest to inventory" centered primary onPress={() => router.push({
        pathname: '/inventory/edit', params: { harvestCrop: cycle.crop, harvestCycleId: cycle.id },
      })} />
    </View>}
    {action === 'harvest' && <View style={styles.card} {...(Platform.OS === 'web' && { dataSet: { hygrowPanel: 'true' } })}>
      <Text style={styles.secondary}>{'End this crop cycle and keep its readings and notes in the archive.'}</Text>
      <View style={styles.formActions}>
        <Button label="Cancel" grouped onPress={closePanel} disabled={busy} />
        <Button label="Confirm harvest" grouped primary disabled={busy} onPress={() => work(async () => {
          const { cycle: harvested } = await harvestDeviceCycle(selected.deviceId, cycle.id, workspace ?? undefined);
          if (!sessionMatches()) return;
          setCatalog(previous => previous.uid === uid
            ? { ...previous, items: previous.items.map(item => item.id === harvested.id ? harvested : item) } : previous);
          setAction(null);
          router.replace(cropHref(harvested, true));
          void Promise.allSettled([refreshCycles(), refreshDirectory()]);
        })} />
      </View>
    </View>}
    {action === 'log' && <View style={styles.card} {...(Platform.OS === 'web' && { dataSet: { hygrowPanel: 'true' } })}>
      <Text accessibilityRole="header" style={styles.heading}>{editing ? 'Edit crop log' : 'Add crop log'}{entryDate ? ' · ' + entryDate : ''}</Text>
      {input('Notes', notes, setNotes, { multiline: true, maxLength: 2000 })}
      <Text style={styles.secondary}>{autoStage ? 'Day ' + autoStage.day + ' · Estimated ' + autoStage.stage : 'Set the stage for this observation.'}</Text>
      <View style={styles.actions}>
        <Button label="Automatic" selected={!stage} onPress={() => setStage('')} />
        {getCropStageNames(cycle?.crop ?? '', stage).map(value => <Button key={value} label={value} selected={value === stage} onPress={() => setStage(value)} />)}
      </View>
      {(photo?.uri || editing?.imageUrl) && <SafeImage useFallback={false} source={{ uri: photo?.uri || editing.imageUrl }} style={styles.photo} resizeMode="cover" />}
      <View style={styles.photoActions}>
        <Button label={editing?.imageUrl ? 'Replace photo' : 'Choose photo'} grouped onPress={() => choosePhoto(false)} disabled={busy} />
        {Platform.OS !== 'web' && <Button label="Take photo" grouped onPress={() => choosePhoto(true)} disabled={busy} />}
      </View>
      {photo && <Text style={styles.secondary}>The photo is saved with this log.</Text>}
      <View style={styles.formActions}>
        <Button label="Cancel" grouped onPress={closePanel} disabled={busy} />
        <Button label="Save log" grouped primary onPress={saveLog} disabled={busy || (!notes.trim() && !photo && !editing)} />
      </View>
    </View>}
    {action === 'photo' && editing?.imageUrl && <View style={styles.card} {...(Platform.OS === 'web' && { dataSet: { hygrowPanel: 'true' } })}>
      <Text accessibilityRole="header" style={styles.heading}>Saved photo</Text>
      <SafeImage useFallback={false} source={{ uri: editing.imageUrl }} style={styles.photo} resizeMode="contain"
        accessibilityLabel="Saved crop photo" />
      {editing.photoExpiresAt && <Text style={styles.secondary}>Available until {new Date(editing.photoExpiresAt).toLocaleDateString()}.</Text>}
      <Button label="Close photo" onPress={closePanel} disabled={busy} centered />
    </View>}
    {busy && <ActivityIndicator color={theme.accent} />}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
  </>;
  const currentSync = syncStatus?.scope === recordScope ? syncStatus : null;
  const observations = records.scope === recordScope ? records.notes : [];
  const selectedDay = expandedDay ?? allLogs[0]?.dateString;
  const readingTiles = readings => metrics
    .filter(metric => savedKeys.includes(metric.key) && Number.isFinite(readings?.[metric.key]))
    .map(metric => <View key={metric.key} style={styles.metricTile}>
      <Text style={styles.secondary}>{metric.short}</Text>
      <Text style={styles.metricValue}>{Number(readings[metric.key].toFixed(2))} {metric.unit}</Text>
    </View>);
  const applyDayChange = async task => {
    if (!sessionMatches() || currentScope.current !== recordScope) return;
    const result = await task();
    if (!sessionMatches() || currentScope.current !== recordScope) return;
    setDeleteTarget(null);
    closePanel();
    if (result?.dateString) setExpandedDay(result.dateString);
    refreshNotes(revision => revision + 1);
  };
  const openOverview = () => router.replace(cropHref(cycle));
  return <ScrollView ref={scrollRef} style={styles.screen} contentContainerStyle={[styles.content, detailedLogs && styles.detailedContent]} keyboardShouldPersistTaps="handled" testID="device-crop-logs">
    {detailedLogs && cycle ? <>
      <Button icon={ArrowLeft} label="Crop overview" onPress={openOverview} />
      <View style={[styles.card, styles.logHeader]} {...(Platform.OS === 'web' && { dataSet: { hygrowPanel: 'true' } })}>
        <View style={styles.logHeadingRow}>
          <View style={styles.logIconTile}>{ClipboardList && <ClipboardList size={23} color={theme.accent} />}</View>
          <View style={styles.logHeadingCopy}>
            <Text accessibilityRole="header" style={styles.logTitle}>{cycle.crop} logs</Text>
            <Text style={styles.secondary}>{selectedName}</Text>
          </View>
        </View>
        <View style={styles.actions}>
          {isCurrent && <Button icon={Plus} label="Add manual log" onPress={() => openLog(null)} disabled={busy} />}
          {isCurrent && <Button icon={Activity} label="Save current readings" primary disabled={busy}
            onPress={() => work(() => applyDayChange(() => saveLatestDeviceReadings(cycle.deviceId, cycle.id, workspace ?? undefined)))} />}
          <Button icon={RefreshCw} label={currentSync?.loading ? 'Syncing…' : 'Sync latest records'} disabled={busy || currentSync?.loading}
            onPress={() => refreshNotes(revision => revision + 1)} />
          <Button icon={Download} label="Export logs" disabled={!allLogs.length || busy} onPress={() => setExportScope(recordScope)} />
        </View>
        {!currentSync || currentSync.loading ? <Text role="status" style={styles.secondary}>Loading saved records…</Text>
          : currentSync.error ? <Text accessibilityRole="alert" style={styles.error}>Could not sync all records. Saved records may be out of date.</Text>
          : <Text role="status" style={styles.secondary}>Synced with the database.</Text>}
      </View>
      {controls}
      {!allLogs.length && currentSync && !currentSync.loading && !currentSync.error &&
        <Text style={styles.secondary}>No day logs saved yet.</Text>}
      {allLogs.map(day => {
        const date = day.dateString;
        const expanded = selectedDay === date;
        const count = day.sampleCount ?? 0;
        const entries = expanded ? observations.filter(log => log.dateString === date) : [];
        return <View key={date} style={styles.card} {...(Platform.OS === 'web' && { dataSet: { hygrowPanel: 'true' } })}>
          <PressableScale accessibilityRole="button" accessibilityState={{ expanded }}
            onPress={() => { setExpandedDay(expanded ? '' : date); setDeleteTarget(null); }}
            style={styles.logHeadingRow}>
            <View style={styles.logHeadingCopy}>
              <Text style={styles.heading}>{date}</Text>
              <Text style={styles.secondary}>{count} {count === 1 ? 'sensor sample' : 'sensor samples'} in daily average</Text>
            </View>
            {day.stage ? <Text style={[styles.secondary, styles.stageTag]}>{day.stage}</Text> : null}
            {ChevronDown && <ChevronDown size={18} color={theme.accent} style={{ transform: [{ rotate: expanded ? '180deg' : '0deg' }] }} />}
          </PressableScale>
          {expanded && <>
            <View style={styles.actions}>{readingTiles(day.readings)}</View>
            {entries.map(log => <View key={log.id} style={styles.logEntry}>
              {log.readings && <><Text style={styles.heading}>Saved sensor snapshot</Text>
                <View style={styles.actions}>{readingTiles(log.readings)}</View></>}
              {log.notes ? <Text style={styles.logNotes}>{log.notes}</Text> : null}
              {log.imageUrl && <PressableScale accessibilityRole="button" accessibilityLabel="View log photo"
                onPress={() => inspectPhoto(log)} style={styles.logPreview}>
                <SafeImage source={{ uri: log.imageUrl }} useFallback={false} style={styles.previewImage} resizeMode="cover" />
              </PressableScale>}
              {deleteTarget === 'photo:' + log.id ? <View style={styles.actions}>
                <Button label="Cancel" onPress={() => setDeleteTarget(null)} disabled={busy} />
                <Button icon={Trash2} label="Confirm photo removal" danger disabled={busy} onPress={() => work(() => applyDayChange(() =>
                  updateDeviceCycleObservation(cycle.deviceId, cycle.id, log.id, {
                    notes: log.notes ?? '', stage: log.stageSource === 'estimated' ? '' : log.stage ?? '', imageBase64: null,
                  }, workspace ?? undefined)))} />
              </View> : <View style={styles.actions}>
                <Button icon={Pencil} label={log.imageUrl ? 'Edit notes or photo' : 'Edit entry'} onPress={() => openLog(log, date)} disabled={busy} />
                {log.imageUrl && <Button icon={Trash2} label="Remove photo…" onPress={() => setDeleteTarget('photo:' + log.id)} disabled={busy} />}
              </View>}
            </View>)}
            {deleteTarget === 'day:' + date ? <>
              <Text style={styles.secondary}>Delete this day’s saved readings, notes, and photos? New sensor uploads can start a new day log.</Text>
              <View style={styles.actions}>
                <Button label="Cancel" onPress={() => setDeleteTarget(null)} disabled={busy} />
                <PressableScale accessibilityRole="button" style={[styles.button, styles.deleteButton]} disabled={busy}
                  onPress={() => work(() => applyDayChange(() => deleteDeviceLogDay(cycle.deviceId, cycle.id, date, workspace ?? undefined)))}>
                  <Text style={styles.error}>Delete day log</Text>
                </PressableScale>
              </View>
            </> : <View style={styles.actions}>
              <Button icon={Plus} label="Add note" onPress={() => openLog(null, date)} disabled={busy} />
              <Button icon={Camera} label="Add photo" onPress={() => { openLog(null, date); void choosePhoto(false); }} disabled={busy} />
              <Button icon={Trash2} label="Delete day…" onPress={() => setDeleteTarget('day:' + date)} disabled={busy} />
            </View>}
          </>}
        </View>;
      })}
    </> : <PlantEvidenceWorkspace
      key={cycle?.id ?? selected.deviceId}
      plant={cycle ? { name: cycle.crop, plantingDate: cycle.plantingDate, expectedDays: cycle.expectedDays,
        timeZone, status: cycle.status, endedAt: cycle.endedAt } : null}
      sensorSet={{ id: managedSetId(selected.deviceId), name: selectedName,
        ...(cycle && { cropTargets: { crop: cycle.crop, timeZone, targets: cycle.targets, nightTargets: cycle.nightTargets } }) }}
      logs={allLogs} chartLogs={chartLogs} chartWindow={chartWindow} showingEarlierDates={chartEnd < latestDay}
      workspaceTelemetry={workspace ? { ...scopedTelemetry, deviceId: device?.deviceId } : undefined}
      onChartDay={anchorChart} metrics={visibleMetrics} period={actualPeriod} onPeriod={changePeriod}
      liveEnabled={isCurrent} trendsEnabled={trendsEnabled} canAdd={isCurrent} logOptions={logOptions}
      deviceOffline={Boolean(device && !telemetryLoading && stale)}
      onAdd={() => openLog(null)}
      onMarkHarvested={isCurrent ? () => changePanel('harvest') : undefined} harvestDisabled={busy}
      onExport={() => setExportScope(recordScope)}
      onInspectPhoto={inspectPhoto} onDownload={day => work(() => exportRecords([day], { format: 'zip', from: day.dateString, to: day.dateString }))} exporting={busy}
      controls={controls} onBack={() => router.canGoBack() ? router.back() : backToCatalog()}
      emptyMessage={cycle ? undefined : device?.activeCycleId
        ? (catalogLoading ? 'Loading the active crop…' : 'The active crop is unavailable. Reconnect to load it.')
        : 'Choose a crop to start tracking readings for this device.'}
    />}
    {cycle && recordScope && exportScope === recordScope && <PlantLogExportDialog cropName={cycle.crop}
      dates={allLogs.map(day => day.dateString)} currentDates={actualPeriod === 'live' ? [] : chartLogs.map(day => day.dateString)}
      onClose={() => setExportScope(null)} onExport={selection => exportRecords(allLogs, selection)} />}
  </ScrollView>;
}

function createStyles(theme) {
  return StyleSheet.create({
    screen: { flex: 1 },
    content: { width: '100%', maxWidth: 1460, alignSelf: 'center', padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.md },
    detailedContent: { maxWidth: 920 },
    card: { borderRadius: borderRadius.lg, padding: spacing.md, gap: spacing.sm, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border },
    heading: { ...typography.h3, color: theme.text },
    logHeader: { padding: spacing.lg, gap: spacing.md },
    logHeadingRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
    logHeadingCopy: { flex: 1, minWidth: 110 },
    logIconTile: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: borderRadius.md, backgroundColor: theme.surfaceLight },
    logTitle: { ...typography.h2, color: theme.text },
    logNotes: { ...typography.body, color: theme.text },
    logEntry: { borderTopWidth: 1, borderTopColor: theme.border, gap: spacing.sm, paddingTop: spacing.sm },
    logPreview: { width: '100%', maxWidth: 300, overflow: 'hidden', borderRadius: borderRadius.md, backgroundColor: theme.surfaceLight },
    previewImage: { width: '100%', height: 130 },
    stageTag: { backgroundColor: theme.surfaceLight, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: borderRadius.md },
    metricTile: { flexGrow: 1, flexBasis: 125, maxWidth: 230, padding: spacing.sm, gap: spacing.xs, borderRadius: borderRadius.md, backgroundColor: theme.surfaceLight },
    metricValue: { ...typography.h3, color: theme.accent },
    secondary: { ...typography.bodySmall, color: theme.textSecondary },
    error: { ...typography.bodySmall, color: theme.danger },
    deleteButton: { borderColor: theme.danger },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    emptyActions: { gap: spacing.sm },
    photoActions: { flexDirection: 'row', gap: spacing.sm },
    formActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm, paddingTop: spacing.sm,
      borderTopWidth: 1, borderTopColor: theme.border },
    button: { minHeight: 44, maxWidth: '100%', alignSelf: 'flex-start', flexDirection: 'row', gap: spacing.xs, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.md, paddingVertical: spacing.xs, backgroundColor: theme.surface, borderRadius: borderRadius.md, borderWidth: 1, borderColor: theme.border },
    centeredButton: { alignSelf: 'center', paddingHorizontal: spacing.lg },
    groupedButton: { flex: 1, minWidth: 0, alignSelf: 'stretch' },
    primaryButton: { backgroundColor: theme.action, borderColor: theme.action },
    selectedButton: { backgroundColor: theme.activeTint, borderColor: theme.primary },
    buttonText: { ...typography.bodySmall, ...buttonLabelAlignment, color: theme.accent, fontWeight: '700' },
    primaryButtonText: { color: theme.actionText },
    input: { minHeight: 44, paddingHorizontal: spacing.sm, borderRadius: borderRadius.md, borderWidth: 1, borderColor: theme.border, color: theme.text },
    photo: { width: '100%', height: 180, borderRadius: borderRadius.md, backgroundColor: theme.surfaceLight },
  });
}
