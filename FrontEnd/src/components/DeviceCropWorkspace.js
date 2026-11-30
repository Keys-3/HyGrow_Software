import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { auth, db } from '../../firebase';
import useAppStore from '../store/useAppStore';
import { managedSetId, refreshOwnedDevices, selectManagedDevice, useDeviceDirectory } from '../store/deviceDirectory';
import { harvestDeviceCycle, listAllDeviceCycles, listDeviceCycleLogs, startDeviceCycle } from '../services/ownedDevices';
import { flushCycleDrafts, listCycleDrafts, onCycleDraftsUpdated } from '../services/deviceCycleDrafts';
import { updateLogPhoto } from '../services/updateLogPhoto';
import { exportLogPhotoDataUri } from '../services/plantLogPhotos';
import { downloadLogArchive } from '../services/logCsvDownload';
import { getFarmDateString, getPlantTargets } from '../utils/plantThresholds';
import { estimateCropStage, getExpectedCropDays } from '../utils/cropStages';
import { SENSOR_CHANNELS } from '../utils/sensorPreferences';
import { getVisibleSensorKeys } from '../utils/telemetry';
import useSensorData from '../hooks/useSensorData';
import { borderRadius, spacing, typography, useThemeColors } from '../theme/theme';
import PlantEvidenceWorkspace from './PlantEvidenceWorkspace';
import CropPicker from './CropPicker';
import { PressableScale } from './PressableScale';
import SafeImage from './SafeImage';

const metrics = [
  ['ph', '', 2], ['temperature', '°C', 1], ['tds', 'ppm', 0], ['humidity', '%', 1],
  ['vpd', 'kPa', 2], ['waterLevel', '%', 1], ['lightIntensity', 'lux', 0], ['waterTemp', '°C', 1],
].map(([key, unit, decimals]) => ({ key, unit, decimals, short: key === 'ph' ? 'pH' : key === 'temperature' ? 'Temperature' : SENSOR_CHANNELS[key] }));
const stages = ['Seedling', 'Vegetative', 'Flowering', 'Fruiting', 'Harvest Ready'];
const bound = (days, zone, reference) => {
  const today = getFarmDateString(reference, zone);
  return new Date(Date.parse(today) - (days - 1) * 86400000).toISOString().slice(0, 10);
};

export function DeviceCropWorkspace({ fallback }) {
  const { view } = useLocalSearchParams();
  const router = useRouter();
  const focused = useIsFocused();
  const uid = useAppStore(state => state.user?.id);
  const visibility = useAppStore(state => state.farmerFeatures.sensors);
  const trendsEnabled = useAppStore(state => state.user?.role === 'admin' || state.farmerFeatures.analytics.enabled);
  const { devices, activeDeviceId } = useDeviceDirectory();
  const theme = useThemeColors();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const scrollRef = useRef(null);
  const [catalog, setCatalog] = useState({ uid: null, items: [] });
  const [records, setRecords] = useState({ cycleId: null, days: [], notes: [] });
  const [deviceChoice, setDeviceChoice] = useState(null);
  const [cycleChoice, setCycleChoice] = useState(null);
  const [showLegacy, setShowLegacy] = useState(false);
  const [action, setAction] = useState(null);
  const [editing, setEditing] = useState(null);
  const [period, setPeriod] = useState(view === 'trends' ? 'live' : '7d');
  const [allEntries, setAllEntries] = useState(false);
  const [crop, setCrop] = useState('');
  const [cropChoice, setCropChoice] = useState(null);
  const [date, setDate] = useState('');
  const [duration, setDuration] = useState('');
  const [targetEdits, setTargetEdits] = useState({});
  const [notes, setNotes] = useState('');
  const [stage, setStage] = useState('');
  const [photo, setPhoto] = useState(null);
  const [pending, setPending] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const cycles = catalog.uid === uid ? catalog.items : [];
  const deviceOptions = [...new Map([...cycles.map(cycle => ({
    deviceId: cycle.deviceId, name: cycle.deviceName || cycle.deviceId,
  })), ...devices].map(device => [device.deviceId, device])).values()];
  const selected = deviceOptions.find(device => device.deviceId === deviceChoice) ??
    deviceOptions.find(device => device.deviceId === activeDeviceId) ?? deviceOptions[0];
  const device = devices.find(device => device.deviceId === selected?.deviceId);
  const deviceCycles = cycles.filter(cycle => cycle.deviceId === selected?.deviceId);
  const cycle = deviceCycles.find(cycle => cycle.id === cycleChoice) ??
    deviceCycles.find(cycle => cycle.id === device?.activeCycleId) ?? deviceCycles[0];
  const isCurrent = cycle?.status === 'active' && device?.activeCycleId === cycle.id;
  const zone = cycle?.timeZone || device?.timeZone || 'Asia/Kolkata';
  const startZone = device?.timeZone || 'Asia/Kolkata';
  const reference = cycle?.endedAt ? new Date(cycle.endedAt) : new Date();
  const autoStage = cycle && estimateCropStage({
    crop: cycle.crop, plantingDate: cycle.plantingDate,
    date: editing?.dateString || getFarmDateString(new Date(), zone),
    expectedDays: cycle.expectedDays,
  });
  const { current } = useSensorData(device ? managedSetId(device.deviceId) : undefined);
  const hardware = device && current?.deviceId === device.deviceId ? current : null;
  const visibleKeys = getVisibleSensorKeys(hardware, visibility);
  const visibleMetrics = metrics.filter(metric => visibleKeys.includes(metric.key));
  const defaults = useMemo(() => {
    const { day, night } = getPlantTargets({ crop });
    return Object.fromEntries(Object.entries(day).map(([key, limits]) => [key, {
      min: Math.min(limits.min, night[key]?.min ?? limits.min), max: Math.max(limits.max, night[key]?.max ?? limits.max),
    }]));
  }, [crop]);

  const refreshCycles = useCallback(async () => {
    if (!uid) return;
    const response = await listAllDeviceCycles();
    if (auth.currentUser?.uid !== uid) return;
    setCatalog({ uid, items: response.cycles });
    void AsyncStorage.setItem('hygrow-crop-cycles:' + uid, JSON.stringify(response.cycles)).catch(() => {});
  }, [uid]);

  useEffect(() => {
    if (!uid || !focused) return;
    let active = true;
    let fetched = false;
    void AsyncStorage.getItem('hygrow-crop-cycles:' + uid).then(value => {
      if (active && !fetched && value && auth.currentUser?.uid === uid) setCatalog({ uid, items: JSON.parse(value) });
    }).catch(() => {});
    void refreshCycles().then(() => { fetched = true; }).catch(() => {});
    return () => { active = false; };
  }, [uid, focused, refreshCycles]);

  useEffect(() => { if (view === 'trends') setPeriod('live'); }, [view]);

  useEffect(() => {
    if (!uid || !cycle?.id || !focused) return;
    const cycleId = cycle.id;
    const cache = 'hygrow-cycle-days:' + uid + ':' + cycleId;
    const noteCache = 'hygrow-cycle-notes:' + uid + ':' + cycleId;
    let active = true;
    let fetched = false;
    const update = change => {
      if (active && auth.currentUser?.uid === uid) setRecords(previous => ({
        ...(previous.cycleId === cycleId ? previous : { cycleId, days: [], notes: [] }), ...change,
      }));
    };
    let notesFetched = false;
    const unsubscribe = onSnapshot(query(collection(db, 'plant_logs'), where('userId', '==', uid), where('cycleId', '==', cycleId)), { includeMetadataChanges: true },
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
    const fetchDays = () => listDeviceCycleLogs(cycle.deviceId, cycleId).then(({ logs }) => {
      fetched = true;
      update({ days: logs });
      if (active && auth.currentUser?.uid === uid) void AsyncStorage.setItem(cache, JSON.stringify(logs)).catch(() => {});
    }).catch(() => {});
    void AsyncStorage.getItem(cache).then(value => { if (!fetched && value) update({ days: JSON.parse(value) }); }).catch(() => {});
    void fetchDays();
    const timer = setInterval(fetchDays, 30_000);
    const refreshDrafts = () => listCycleDrafts(uid, cycleId).then(items => {
      if (active && auth.currentUser?.uid === uid) setPending(items);
    }).catch(() => {});
    void refreshDrafts();
    const unsubscribeDrafts = onCycleDraftsUpdated(refreshDrafts);
    return () => { active = false; unsubscribe(); unsubscribeDrafts(); clearInterval(timer); };
  }, [uid, focused, cycle?.id, cycle?.deviceId, cycle?.ownershipEpoch]);

  const allLogs = useMemo(() => {
    if (!cycle || records.cycleId !== cycle.id) return [];
    const days = new Map(records.days.map(day => {
      const targets = Object.entries(cycle.targets ?? {}).filter(([key]) => Number.isFinite(day.readings?.[key]));
      const isOptimal = targets.length ? targets.every(([key, target]) =>
        day.readings[key] >= target.min && day.readings[key] <= target.max) : undefined;
      return [day.dateString, {
        ...day, id: cycle.id + '-' + day.dateString, sensorSetId: managedSetId(cycle.deviceId),
        photos: [], isOptimal, formattedDate: day.dateString,
      }];
    }));
    const timestamp = observation => typeof observation.timestamp === 'string' ? observation.timestamp : '';
    for (const observation of [...records.notes].sort((a, b) => timestamp(a).localeCompare(timestamp(b)))) {
      const dateString = observation.dateString || timestamp(observation).slice(0, 10);
      if (typeof dateString !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateString)) continue;
      const day = days.get(dateString) ?? {
        id: cycle.id + '-' + dateString, sensorSetId: managedSetId(cycle.deviceId), dateString, formattedDate: dateString,
        readings: {}, photos: [],
      };
      if (observation.notes) day.notes = observation.notes;
      if (observation.stage) day.stage = observation.stage;
      if (observation.imageUrl) day.photos.unshift(observation);
      days.set(dateString, day);
    }
    return [...days.values()].sort((a, b) => b.dateString.localeCompare(a.dateString));
  }, [cycle, records]);

  function changePanel(value) {
    setError('');
    setAction(previous => previous === value ? null : value);
    if (value === 'start' || value === 'harvest') scrollRef.current?.scrollTo({ y: 0, animated: false });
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
    setEditing(existing);
    setNotes(existing?.notes ?? '');
    setStage(existing?.stage ?? '');
    setPhoto(null);
    setError('');
    setAction('log');
  }

  function saveLog() {
    return work(async () => {
      await updateLogPhoto(uid, editing.id, {
        notes, stage, ...(photo && { imageUrl: photo.uri, imageBase64: photo.base64 }),
      });
      setAction(null);
      setPhoto(null);
    });
  }

  function exportDays(days) {
    return work(async () => {
      const photos = {};
      for (const day of days) for (const item of day.photos) {
        if (item.imageUrl?.startsWith('hygrow-photo:') && !photos[item.imageUrl]) photos[item.imageUrl] = await exportLogPhotoDataUri(item.imageUrl);
      }
      const { buildPlantLogExport } = await import('../utils/plantLogExport');
      const result = buildPlantLogExport({ id: cycle.id, name: cycle.crop, zone: selected.name }, days, photos, visibleMetrics.map(metric => metric.key));
      await downloadLogArchive(cycle.id + '_plant_logs.zip', result.archive);
    });
  }

  const actualPeriod = period === 'live' && !isCurrent ? '7d' : period;
  const since = actualPeriod === '365d' || allEntries ? '' : bound(actualPeriod === 'live' ? 7 : Number.parseInt(actualPeriod, 10), zone, reference);
  const filtered = allLogs.filter(log => log.dateString >= since);
  const input = (label, value, onChangeText, options = {}) => <TextInput accessibilityLabel={label} placeholder={label}
    placeholderTextColor={theme.textMuted} value={value} onChangeText={onChangeText} style={styles.input} {...options} />;
  const Button = ({ label, onPress, disabled = false, selected }) => <PressableScale accessibilityRole="button"
    accessibilityState={selected === undefined ? undefined : { selected }} onPress={onPress} disabled={disabled}
    style={[styles.button, selected && styles.selectedButton, disabled && { opacity: 0.55 }]}><Text style={styles.buttonText}>{label}</Text></PressableScale>;
  if (showLegacy || !selected) return selected ? <View style={{ flex: 1 }}>
    <View style={styles.switchBack}><Button label="Device crop cycles" onPress={() => setShowLegacy(false)} /></View>{fallback}
  </View> : fallback;
  const management = <View style={styles.actions}>
    {device && !device.activeCycleId && <Button label="Start crop" onPress={() => {
      setCrop('');
      setCropChoice(null);
      setDate(getFarmDateString(new Date(), startZone));
      setDuration('');
      setTargetEdits({});
      changePanel('start');
    }} disabled={busy} />}
    {isCurrent && <Button label="Mark harvested" onPress={() => changePanel('harvest')} disabled={busy} />}
    <Button label="Earlier plant records" onPress={() => setShowLegacy(true)} />
  </View>;
  const controls = <>
    {!cycle && management}
    {action === 'device' && <View style={styles.card}>{deviceOptions.map(candidate => <Button key={candidate.deviceId}
      label={candidate.name} onPress={() => { setDeviceChoice(candidate.deviceId); setCycleChoice(null); setAction(null); setAllEntries(false);
        if (devices.some(item => item.deviceId === candidate.deviceId)) selectManagedDevice(candidate.deviceId);
      }} />)}</View>}
    {action === 'cycle' && <View style={styles.card}>{deviceCycles.map(item => <Button key={item.id}
      label={item.crop + ' · ' + item.plantingDate + ' · ' + item.status} onPress={() => { setCycleChoice(item.id); setAction(null); setAllEntries(false); }} />)}</View>}
    {action === 'start' && <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.heading}>Start crop on {selected.name}</Text>
      <CropPicker choice={cropChoice} name={crop} disabled={busy} onChangeName={setCrop}
        onChoose={(key, name) => {
          setCropChoice(key);
          setCrop(name);
          setTargetEdits({});
          setDuration('');
        }} />
      {input('Planting date (YYYY-MM-DD)', date, setDate, { maxLength: 10 })}
      {input('Expected days to harvest (optional)', duration, setDuration, { keyboardType: 'number-pad',
        placeholder: getExpectedCropDays(crop) ? `${getExpectedCropDays(crop)} days estimated for this crop` : undefined })}
      {crop.trim() && visibleMetrics.length > 0 ? <Text style={styles.secondary}>Set ranges for this cycle. The dashboard uses these ranges for this device.</Text> : null}
      {!!crop.trim() && visibleMetrics.map(metric => <View key={metric.key} style={styles.range}>
        <Text style={styles.secondary}>{metric.short}</Text>
        {['min', 'max'].map(limit => <View key={limit} style={{ flex: 1 }}>
          {input(metric.short + ' ' + limit, targetEdits[metric.key]?.[limit] ?? String(defaults[metric.key][limit]),
            value => setTargetEdits(old => ({ ...old, [metric.key]: { ...old[metric.key], [limit]: value } })), { keyboardType: 'numbers-and-punctuation' })}
        </View>)}
      </View>)}
      <Button label="Start cycle" disabled={busy || !device || !!device.activeCycleId || !crop.trim() || !date} onPress={() => work(async () => {
        const enteredDuration = duration.trim();
        const expectedDays = enteredDuration ? Number(enteredDuration) : undefined;
        if (expectedDays !== undefined && (!/^\d+$/.test(enteredDuration) || !Number.isSafeInteger(expectedDays) || expectedDays < 1)) {
          throw new Error('Enter a positive whole number for the expected days to harvest.');
        }
        const targets = Object.fromEntries(visibleMetrics.map(({ key }) => {
          const pair = Object.fromEntries(['min', 'max'].map(limit => [limit, Number(targetEdits[key]?.[limit] || defaults[key][limit])]));
          if (!Number.isFinite(pair.min) || !Number.isFinite(pair.max) || pair.min >= pair.max) throw new Error('Fix the target range for ' + SENSOR_CHANNELS[key] + '.');
          return [key, pair];
        }));
        const result = await startDeviceCycle(device.deviceId, {
          crop: crop.trim(), plantingDate: date, timeZone: startZone, targets,
          ...(expectedDays !== undefined && { expectedDays }),
        });
        await Promise.all([refreshCycles(), refreshOwnedDevices()]);
        setCycleChoice(result.cycle.id);
        setPeriod('7d');
        setAction(null);
      })} />
    </View>}
    {action === 'harvest' && <View style={styles.card}>
      <Text style={styles.secondary}>End this crop cycle and keep its readings, photos and notes in the archive.</Text>
      <Button label="Confirm harvest" disabled={busy} onPress={() => work(async () => {
        await harvestDeviceCycle(selected.deviceId, cycle.id);
        await Promise.all([refreshCycles(), refreshOwnedDevices()]);
        setAction(null);
      })} />
    </View>}
    {action === 'log' && <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.heading}>{editing ? 'Edit crop log' : 'Add crop log'}</Text>
      {input('Notes', notes, setNotes, { multiline: true, maxLength: 2000 })}
      <Text style={styles.secondary}>{autoStage ? 'Day ' + autoStage.day + ' · Estimated ' + autoStage.stage : 'Set the stage for this observation.'}</Text>
      <View style={styles.actions}>
        <Button label="Automatic" selected={!stage} onPress={() => setStage('')} />
        {stages.map(value => <Button key={value} label={value} selected={value === stage} onPress={() => setStage(value)} />)}
      </View>
      {(photo?.uri || editing?.imageUrl) && <SafeImage useFallback={false} source={{ uri: photo?.uri || editing.imageUrl }} style={styles.photo} resizeMode="cover" />}
      <View style={styles.actions}>
        <Button label="Choose photo" onPress={() => choosePhoto(false)} disabled={busy} />
        {Platform.OS !== 'web' && <Button label="Take photo" onPress={() => choosePhoto(true)} disabled={busy} />}
        <Button label="Save log" onPress={saveLog} disabled={busy || (!notes.trim() && !photo && !editing)} />
      </View>
    </View>}
    {action && <Button label="Close" onPress={() => { setAction(null); setPhoto(null); }} disabled={busy} />}
    {busy && <ActivityIndicator color={theme.primary} />}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    {pending.some(item => item.scope.id === cycle?.id) && <View style={styles.card}>
      <Text style={styles.secondary}>Crop logs saved on this device are waiting to sync.</Text>
      <Button label="Sync pending" onPress={() => work(() => flushCycleDrafts(uid))} disabled={busy} />
    </View>}
  </>;
  return <ScrollView ref={scrollRef} style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" testID="device-crop-logs">
    <PlantEvidenceWorkspace
      key={cycle?.id ?? selected.deviceId}
      plant={cycle ? { name: cycle.crop, plantingDate: cycle.plantingDate, expectedDays: cycle.expectedDays,
        timeZone: zone, status: cycle.status, endedAt: cycle.endedAt } : null}
      sensorSet={{ id: managedSetId(selected.deviceId), name: selected.name,
        ...(cycle && { thresholdPolicy: { mode: 'manual', timeZone: zone, day: cycle.targets, night: cycle.targets } }) }}
      logs={filtered} allLogs={allLogs} metrics={visibleMetrics} period={actualPeriod} onPeriod={value => { setPeriod(value); setAllEntries(false); }}
      liveEnabled={isCurrent} trendsEnabled={trendsEnabled} canAdd={isCurrent} deviceLabel="Device"
      onCrops={deviceCycles.length > 0 ? () => changePanel('cycle') : undefined}
      onZone={() => changePanel('device')} onAdd={() => router.push({ pathname: '/plant-photo', params: { deviceId: cycle.deviceId, cycleId: cycle.id } })}
      onExport={() => exportDays(allLogs)} onDetails={() => setAllEntries(value => !value)} showAllEntries={allEntries}
      onInspectPhoto={openLog} onDownload={day => exportDays([day])} exporting={busy}
      controls={controls} emptyMessage={!cycle ? 'Start a crop cycle to keep readings and photos for this device.' : undefined}
    />
    {cycle && management}
  </ScrollView>;
}

function createStyles(theme) {
  return StyleSheet.create({
    screen: { flex: 1 },
    content: { width: '100%', maxWidth: 1460, alignSelf: 'center', padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.md },
    switchBack: { padding: spacing.md },
    card: { borderRadius: borderRadius.lg, padding: spacing.md, gap: spacing.sm, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border },
    heading: { ...typography.h3, color: theme.text },
    secondary: { ...typography.bodySmall, color: theme.textSecondary },
    error: { ...typography.bodySmall, color: theme.danger },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    range: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    button: { minHeight: 44, alignSelf: 'flex-start', justifyContent: 'center', paddingHorizontal: spacing.sm, backgroundColor: theme.surface, borderRadius: borderRadius.md, borderWidth: 1, borderColor: theme.border },
    selectedButton: { backgroundColor: theme.activeTint, borderColor: theme.primary },
    buttonText: { ...typography.bodySmall, color: theme.primary, fontWeight: '700' },
    input: { minHeight: 44, paddingHorizontal: spacing.sm, borderRadius: borderRadius.md, borderWidth: 1, borderColor: theme.border, color: theme.text },
    photo: { width: '100%', height: 180, borderRadius: borderRadius.md, backgroundColor: theme.surfaceLight },
  });
}
