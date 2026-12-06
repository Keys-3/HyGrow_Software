import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { randomUUID } from 'expo-crypto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { auth, db } from '../../firebase';
import { getCoolifySessionUid, usesCoolifyAccounts } from '../services/coolifyAccount';
import useAppStore from '../store/useAppStore';
import { managedSetId, refreshOwnedDevices, selectManagedDevice, useDeviceDirectory } from '../store/deviceDirectory';
import { createDeviceCycleObservation, harvestDeviceCycle, listAllDeviceCycles, listDeviceCycleLogs, listDeviceCycleObservations } from '../services/ownedDevices';
import { flushCycleDrafts, listCycleDrafts, onCycleDraftsUpdated } from '../services/deviceCycleDrafts';
import { updateLogPhoto } from '../services/updateLogPhoto';
import { exportLogPhotoDataUri } from '../services/plantLogPhotos';
import { readPhotoBase64 } from '../services/logPhotoFiles';
import { CROP_PHOTO_PREFIX, isStoredLogPhoto } from '../utils/logPhotoData';
import { downloadLogArchive } from '../services/logCsvDownload';
import { plantLogsInWindow } from '../utils/plantLogWindow';
import { getFarmDateString } from '../utils/plantThresholds';
import { estimateCropStage, getCropStageNames } from '../utils/cropStages';
import { SENSOR_CHANNELS } from '../utils/sensorPreferences';
import { getVisibleSensorKeys } from '../utils/telemetry';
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
const currentDeviceOwner = () => usesCoolifyAccounts ? getCoolifySessionUid() : auth?.currentUser?.uid;
export function DeviceCropWorkspace({ renderLegacy, isDetail = false }) {
  const { view, mode, plantId, deviceId: requestedDeviceId, cycleId: requestedCycleId } = useLocalSearchParams();
  const router = useRouter();
  const focused = useIsFocused();
  const uid = useAppStore(state => state.user?.id);
  const role = useAppStore(state => state.user?.role);
  const visibility = useAppStore(state => state.farmerFeatures.sensors);
  const trendsEnabled = useAppStore(state => state.user?.role === 'admin' || state.farmerFeatures.analytics.enabled);
  const directory = useDeviceDirectory();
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
  const [period, setPeriod] = useState(view === 'trends' ? 'live' : '7d');
  const [notes, setNotes] = useState('');
  const [stage, setStage] = useState('');
  const [photo, setPhoto] = useState(null);
  const [pending, setPending] = useState({ scope: null, items: [] });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notesRevision, refreshNotes] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!focused) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, [focused]);

  const cycles = catalog.uid === uid ? catalog.items : [];
  const catalogLoading = catalog.uid !== uid || !catalog.settled;
  const explicitLegacy = !usesCoolifyAccounts && (mode === 'legacy' || (mode !== 'paired' && plantId !== undefined));
  const hasDeviceId = typeof requestedDeviceId === 'string' && requestedDeviceId.length > 0;
  const hasCycleId = typeof requestedCycleId === 'string' && requestedCycleId.length > 0;
  const hasPairedRequest = mode === 'paired' || requestedDeviceId !== undefined || requestedCycleId !== undefined;
  const deviceOnlyDetail = isDetail && hasDeviceId && requestedCycleId === undefined;
  const wantsDetail = !explicitLegacy && (isDetail || hasPairedRequest || view === 'trends');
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
  const timeZone = cycle?.timeZone || device?.timeZone || 'Asia/Kolkata';
  const reference = new Date(cycle?.endedAt ?? now);
  const autoStage = cycle && estimateCropStage({
    crop: cycle.crop, plantingDate: cycle.plantingDate,
    date: editing?.dateString || getFarmDateString(reference, timeZone),
    expectedDays: cycle.expectedDays,
  });
  const { current, loading: telemetryLoading, stale } = useSensorData(device ? managedSetId(device.deviceId) : null);
  const hardware = device && current?.deviceId === device.deviceId ? current : null;
  const visibleKeys = getVisibleSensorKeys(hardware, visibility);
  const visibleMetrics = metrics.filter(metric => visibleKeys.includes(metric.key));

  const refreshCycles = useCallback(async () => {
    if (!uid) return;
    const response = await listAllDeviceCycles();
    if (currentDeviceOwner() !== uid || useAppStore.getState().user?.id !== uid) return;
    setCatalog({ uid, items: response.cycles, settled: true });
    void AsyncStorage.setItem('hygrow-crop-cycles:' + uid, JSON.stringify(response.cycles)).catch(() => {});
  }, [uid]);

  useEffect(() => {
    if (!uid || !focused || explicitLegacy) return;
    let active = true;
    let fetched = false;
    const currentAccount = () => active && currentDeviceOwner() === uid && useAppStore.getState().user?.id === uid;
    const cached = AsyncStorage.getItem('hygrow-crop-cycles:' + uid).then(value => {
      if (!value || !currentAccount() || fetched) return;
      const items = JSON.parse(value);
      if (Array.isArray(items)) setCatalog({ uid, items, settled: false });
    }).catch(() => {});
    void refreshCycles().then(() => { fetched = true; }).catch(async () => {
      await cached;
      if (currentAccount()) setCatalog(previous => ({ uid, items: previous.uid === uid ? previous.items : [], settled: true }));
    });
    return () => { active = false; };
  }, [uid, focused, explicitLegacy, refreshCycles]);

  useEffect(() => {
    setPeriod(view === 'trends' ? 'live' : '7d');
    observationAttempt.current = null;
    setAction(null);
    setEditing(null);
    setPhoto(null);
    setError('');
  }, [view, recordScope]);

  useEffect(() => {
    if (!recordScope || !focused) return;
    const cycleId = cycle.id;
    const cache = 'hygrow-cycle-days:' + uid + ':' + cycleId;
    const noteCache = (usesCoolifyAccounts ? 'hygrow-coolify-cycle-notes:' : 'hygrow-cycle-notes:') + uid + ':' + cycleId;
    let active = true;
    let fetched = false;
    const update = change => {
      if (active && currentDeviceOwner() === uid && useAppStore.getState().user?.id === uid) setRecords(previous => ({
        ...(previous.scope === recordScope ? previous : { scope: recordScope, days: [], notes: [] }), ...change,
      }));
    };
    let notesFetched = false;
    const unsubscribe = usesCoolifyAccounts ? undefined : onSnapshot(query(collection(db, 'plant_logs'), where('userId', '==', uid), where('cycleId', '==', cycleId)), { includeMetadataChanges: true },
      snapshot => {
        if (snapshot.metadata.fromCache || !active || auth.currentUser?.uid !== uid) return;
        notesFetched = true;
        const notes = snapshot.docs.map(item => ({ ...item.data(), id: item.id }))
          .filter(item => item.deviceId === cycle.deviceId && item.ownershipEpoch === cycle.ownershipEpoch);
        update({ notes });
        void AsyncStorage.setItem(noteCache, JSON.stringify(notes)).catch(() => {});
      },
      () => {});
    void AsyncStorage.getItem(noteCache).then(value => { if (!notesFetched && value) update({ notes: JSON.parse(value) }); }).catch(() => {});
    const fetchNotes = () => listDeviceCycleObservations(cycle.deviceId, cycleId).then(({ observations }) => {
      if (!active || currentDeviceOwner() !== uid) return;
      notesFetched = true;
      update({ notes: observations });
      void AsyncStorage.setItem(noteCache, JSON.stringify(observations)).catch(() => {});
    }).catch(() => {});
    const fetchDays = () => listDeviceCycleLogs(cycle.deviceId, cycleId).then(({ logs }) => {
      fetched = true;
      update({ days: logs });
      if (active && currentDeviceOwner() === uid) void AsyncStorage.setItem(cache, JSON.stringify(logs)).catch(() => {});
    }).catch(() => {});
    void AsyncStorage.getItem(cache).then(value => { if (!fetched && value) update({ days: JSON.parse(value) }); }).catch(() => {});
    void fetchDays();
    if (usesCoolifyAccounts) void fetchNotes();
    const timer = setInterval(() => {
      void fetchDays();
      if (usesCoolifyAccounts) void fetchNotes();
    }, 30_000);
    const refreshDrafts = () => listCycleDrafts(uid, cycleId).then(items => {
      if (active && auth.currentUser?.uid === uid && useAppStore.getState().user?.id === uid) setPending({ scope: recordScope, items });
    }).catch(() => {});
    if (!usesCoolifyAccounts) void refreshDrafts();
    const unsubscribeDrafts = usesCoolifyAccounts ? undefined : onCycleDraftsUpdated(refreshDrafts);
    return () => { active = false; unsubscribe?.(); unsubscribeDrafts?.(); clearInterval(timer); };
  }, [uid, focused, recordScope, cycle?.id, cycle?.deviceId, cycle?.ownershipEpoch, notesRevision]);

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
      if (observation.notes) day.notes = usesCoolifyAccounts && day.notes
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

  function openLog(existing) {
    observationAttempt.current = null;
    setEditing(existing);
    setNotes(existing?.notes ?? '');
    setStage(existing?.stage ?? '');
    setPhoto(null);
    setError('');
    setAction(usesCoolifyAccounts && existing ? 'photo' : 'log');
  }

  function saveLog() {
    return work(async () => {
      if (usesCoolifyAccounts) {
        if (!isCurrent || currentDeviceOwner() !== uid) throw new Error('Open your active crop to add a log.');
        const text = notes.trim();
        const key = JSON.stringify([recordScope, text, stage]);
        if (observationAttempt.current?.key !== key || observationAttempt.current?.photo !== photo) {
          observationAttempt.current = { key, photo, id: randomUUID() };
        }
        const attempt = observationAttempt.current;
        const imageBase64 = photo ? photo.base64 || await readPhotoBase64(photo.uri) : undefined;
        if (currentDeviceOwner() !== uid || observationAttempt.current !== attempt) return;
        await createDeviceCycleObservation(cycle.deviceId, cycle.id, {
          id: attempt.id, notes: text, stage, ...(photo && { imageBase64 }),
        });
        observationAttempt.current = null;
        refreshNotes(revision => revision + 1);
      } else {
        await updateLogPhoto(uid, editing.id, {
          notes, stage, ...(photo && { imageUrl: photo.uri, imageBase64: photo.base64 }),
        });
      }
      setAction(null);
      setPhoto(null);
    });
  }

  function exportDays(days) {
    return work(async () => {
      const photos = {};
      const expired = new Set();
      for (const day of days) for (const item of day.photos) {
        if (!isStoredLogPhoto(item.imageUrl) || photos[item.imageUrl] || expired.has(item.imageUrl)) continue;
        try { photos[item.imageUrl] = await exportLogPhotoDataUri(item.imageUrl); }
        catch (error) {
          if (error?.status !== 404 || !item.imageUrl.startsWith(CROP_PHOTO_PREFIX)) throw error;
          expired.add(item.imageUrl);
        }
      }
      const { buildPlantLogExport } = await import('../utils/plantLogExport');
      const included = expired.size ? days.map(day => ({ ...day, photos: day.photos.filter(item => !expired.has(item.imageUrl)) })) : days;
      const result = buildPlantLogExport({ id: cycle.id, name: cycle.crop }, included, photos, visibleMetrics.map(metric => metric.key));
      await downloadLogArchive(cycle.id + '_plant_logs.zip', result.archive);
    });
  }

  const actualPeriod = period === 'live' && !isCurrent ? '7d' : period;
  const filtered = plantLogsInWindow(allLogs, actualPeriod, getFarmDateString(reference, timeZone));
  const input = (label, value, onChangeText, options = {}) => <TextInput accessibilityLabel={label} placeholder={label}
    placeholderTextColor={theme.textMuted} value={value} onChangeText={onChangeText} style={styles.input} {...options} />;
  const Button = ({ label, onPress, disabled = false, selected, centered, grouped, primary }) => <PressableScale accessibilityRole="button"
    accessibilityState={selected === undefined ? undefined : { selected }} onPress={onPress} disabled={disabled}
    style={[styles.button, selected && styles.selectedButton, centered && styles.centeredButton,
      grouped && compact && styles.groupedButton, primary && styles.primaryButton, disabled && { opacity: 0.55 }]}>
    <Text style={[styles.buttonText, primary && styles.primaryButtonText]}>{label}</Text>
  </PressableScale>;
  const closePanel = () => { setAction(null); setPhoto(null); };
  const backToCatalog = () => router.navigate('/plants');
  const openLegacyCatalog = () => router.push({ pathname: '/plants', params: { mode: 'legacy' } });
  const cropHref = (item, keepView = false) => ({ pathname: '/plant-log', params: {
    mode: 'paired', deviceId: item.deviceId, ...(item.id && { cycleId: item.id }),
    ...(keepView && view === 'trends' && { view }),
  } });
  const manageCrop = owned => router.push({ pathname: '/plant-start', params: {
    deviceId: owned.deviceId, ...(owned.activeCycleId && { replaceCycleId: owned.activeCycleId }),
  } });
  const pairDevice = () => router.push('/manage-devices');

  if (explicitLegacy) return renderLegacy();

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
    return renderLegacy({ managedCatalog: {
      crops: [...ownedEntries, ...historyEntries], summary: hasRecords ? summary : [],
      telemetry: devices.length ? { label: live ? 'Live hardware' : 'Waiting for data', live: Boolean(live) } : undefined,
      onOpen: ({ device, cycle }) => router.push(cropHref(device ?? cycle)),
      onManageCrop: manageCrop,
      emptyMessage: directory.error || 'Add a device to start tracking a crop.',
      emptyAction: { label: directory.error ? 'Retry devices' : 'Add device',
        onPress: directory.error ? () => void refreshOwnedDevices(uid) : pairDevice },
      addDeviceAction: !devices.length && cycles.length && !directory.error ? pairDevice : undefined,
      loading: catalogLoading || (!devices.length && !!directory.loading),
    } });
  }

  if (!selected || (deviceOnlyDetail && !currentDevice) || (hasPairedRequest && !deviceOnlyDetail && !cycle)) {
    if (!hasPairedRequest && !isDetail) return renderLegacy();
    return <PlantLogsCatalog crops={[]} loading={catalogLoading} emptyMessage="This crop log is unavailable."
      footer={<Button label="All plants" onPress={backToCatalog} />} />;
  }

  const logOptions = devices.map(owned => {
    const current = activeCycles.get(owned.deviceId);
    return { id: 'device:' + owned.deviceId, label: owned.name + ' · ' + (current?.crop || owned.activeCrop || 'No crop'),
      selected: current ? cycle?.id === current.id : !cycle && selected.deviceId === owned.deviceId,
      onPress: () => {
        selectManagedDevice(owned.deviceId);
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
  const earlierRecords = !usesCoolifyAccounts && <Button label="Earlier plant records" onPress={openLegacyCatalog} />;
  const controls = <>
    {!cycle && <View style={styles.emptyActions}>
      {device && !device.activeCycleId && <Button label="Choose a crop" onPress={() => manageCrop(device)} disabled={busy} />}
      {earlierRecords}
    </View>}
    {usesCoolifyAccounts && role === 'farmer' && cycle?.status === 'harvested' && <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.heading}>Harvest recorded</Text>
      <Button label="Add harvest to inventory" centered primary onPress={() => router.push({
        pathname: '/inventory/edit', params: { harvestCrop: cycle.crop },
      })} />
    </View>}
    {action === 'harvest' && <View style={styles.card}>
      <Text style={styles.secondary}>{usesCoolifyAccounts ? 'End this crop cycle and keep its readings and notes in the archive.'
        : 'End this crop cycle and keep its readings, photos and notes in the archive.'}</Text>
      <View style={styles.formActions}>
        <Button label="Cancel" grouped onPress={closePanel} disabled={busy} />
        <Button label="Confirm harvest" grouped primary disabled={busy} onPress={() => work(async () => {
          const { cycle: harvested } = await harvestDeviceCycle(selected.deviceId, cycle.id);
          if (currentDeviceOwner() !== uid) return;
          setCatalog(previous => previous.uid === uid
            ? { ...previous, items: previous.items.map(item => item.id === harvested.id ? harvested : item) } : previous);
          setAction(null);
          router.replace(cropHref(harvested, true));
          void Promise.allSettled([refreshCycles(), refreshOwnedDevices()]);
        })} />
      </View>
    </View>}
    {action === 'log' && <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.heading}>{editing ? 'Edit crop log' : 'Add crop log'}</Text>
      {input('Notes', notes, setNotes, { multiline: true, maxLength: 2000 })}
      <Text style={styles.secondary}>{autoStage ? 'Day ' + autoStage.day + ' · Estimated ' + autoStage.stage : 'Set the stage for this observation.'}</Text>
      <View style={styles.actions}>
        <Button label="Automatic" selected={!stage} onPress={() => setStage('')} />
        {getCropStageNames(cycle?.crop ?? '', stage).map(value => <Button key={value} label={value} selected={value === stage} onPress={() => setStage(value)} />)}
      </View>
      {(photo?.uri || editing?.imageUrl) && <SafeImage useFallback={false} source={{ uri: photo?.uri || editing.imageUrl }} style={styles.photo} resizeMode="cover" />}
      <View style={styles.photoActions}>
        <Button label="Choose photo" grouped onPress={() => choosePhoto(false)} disabled={busy} />
        {Platform.OS !== 'web' && <Button label="Take photo" grouped onPress={() => choosePhoto(true)} disabled={busy} />}
      </View>
      {usesCoolifyAccounts && photo && <Text style={styles.secondary}>Photos are kept for three months.</Text>}
      <View style={styles.formActions}>
        <Button label="Cancel" grouped onPress={closePanel} disabled={busy} />
        <Button label="Save log" grouped primary onPress={saveLog} disabled={busy || (!notes.trim() && !photo && !editing)} />
      </View>
    </View>}
    {action === 'photo' && editing?.imageUrl && <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.heading}>Saved photo</Text>
      <SafeImage useFallback={false} source={{ uri: editing.imageUrl }} style={styles.photo} resizeMode="contain"
        accessibilityLabel="Saved crop photo" />
      {editing.photoExpiresAt && <Text style={styles.secondary}>Available until {new Date(editing.photoExpiresAt).toLocaleDateString()}.</Text>}
      <Button label="Close photo" onPress={closePanel} disabled={busy} centered />
    </View>}
    {busy && <ActivityIndicator color={theme.accent} />}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    {pending.scope === recordScope && pending.items.length > 0 && <View style={styles.card}>
      <Text style={styles.secondary}>Crop logs saved on this device are waiting to sync.</Text>
      <Button label="Sync pending" onPress={() => work(() => flushCycleDrafts(uid))} disabled={busy} />
    </View>}
  </>;
  return <ScrollView ref={scrollRef} style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" testID="device-crop-logs">
    <PlantEvidenceWorkspace
      key={cycle?.id ?? selected.deviceId}
      plant={cycle ? { name: cycle.crop, plantingDate: cycle.plantingDate, expectedDays: cycle.expectedDays,
        timeZone, status: cycle.status, endedAt: cycle.endedAt } : null}
      sensorSet={{ id: managedSetId(selected.deviceId), name: selectedName,
        ...(cycle && { cropTargets: { crop: cycle.crop, timeZone, targets: cycle.targets, nightTargets: cycle.nightTargets } }) }}
      logs={filtered} allLogs={allLogs} metrics={visibleMetrics} period={actualPeriod} onPeriod={setPeriod}
      liveEnabled={isCurrent} trendsEnabled={trendsEnabled} canAdd={isCurrent} logOptions={logOptions}
      deviceOffline={Boolean(device && !telemetryLoading && stale)}
      onAdd={usesCoolifyAccounts ? () => openLog(null) : () => router.push({ pathname: '/plant-photo', params: { deviceId: cycle.deviceId, cycleId: cycle.id } })}
      onMarkHarvested={isCurrent ? () => changePanel('harvest') : undefined} harvestDisabled={busy}
      onExport={() => exportDays(filtered)}
      onInspectPhoto={openLog} onDownload={day => exportDays([day])} exporting={busy}
      controls={controls} onBack={() => router.canGoBack() ? router.back() : backToCatalog()}
      emptyMessage={cycle ? undefined : device?.activeCycleId
        ? (catalogLoading ? 'Loading the active crop…' : 'The active crop is unavailable. Reconnect to load it.')
        : 'Choose a crop to start tracking readings for this device.'}
    />
    {cycle && earlierRecords}
  </ScrollView>;
}

function createStyles(theme) {
  return StyleSheet.create({
    screen: { flex: 1 },
    content: { width: '100%', maxWidth: 1460, alignSelf: 'center', padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.md },
    card: { borderRadius: borderRadius.lg, padding: spacing.md, gap: spacing.sm, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border },
    heading: { ...typography.h3, color: theme.text },
    secondary: { ...typography.bodySmall, color: theme.textSecondary },
    error: { ...typography.bodySmall, color: theme.danger },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    emptyActions: { gap: spacing.sm },
    photoActions: { flexDirection: 'row', gap: spacing.sm },
    formActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm, paddingTop: spacing.sm,
      borderTopWidth: 1, borderTopColor: theme.border },
    button: { minHeight: 44, maxWidth: '100%', alignSelf: 'flex-start', alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.md, paddingVertical: spacing.xs, backgroundColor: theme.surface, borderRadius: borderRadius.md, borderWidth: 1, borderColor: theme.border },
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
