import { useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useIsFocused, useLocalSearchParams, useNavigation, useRouter, type Href } from 'expo-router';
import { ArrowLeft, Check, ChevronDown, Cpu, Sprout } from 'lucide-react-native';
import { getCoolifySessionUid } from '../../src/services/coolifyAccount';
import CropPicker, { type CropChoice } from '../../src/components/CropPicker';
import { PressableScale } from '../../src/components/PressableScale';
import { startDeviceCycle } from '../../src/services/ownedDevices';
import { useAccountWorkspace } from '../../src/components/AccountWorkspace';
import { useWorkspaceDevices } from '../../src/hooks/useWorkspaceDevices';
import { useDeviceDirectory } from '../../src/store/deviceDirectory';
import useAppStore from '../../src/store/useAppStore';
import { borderRadius, spacing, typography, useThemeColors } from '../../src/theme/theme';
import { getExpectedCropDays } from '../../src/utils/cropStages';
import { getFarmDateString, getPlantTargets } from '../../src/utils/plantThresholds';

const defaultTimeZone = new Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';

type SetupDevice = { id: string; name: string; timeZone?: string; occupied?: boolean };
type CropStart = { crop: string; plantingDate: string; expectedDays: number; timeZone: string };

export default function PlantStartRoute() {
  const { mode, deviceId, replaceCycleId, returnTo } = useLocalSearchParams();
  const focused = useIsFocused();
  const workspace = useAccountWorkspace();
  const actorId = useAppStore(state => state.user?.id);
  const uid = workspace?.account.id ?? actorId;
  if (!focused || !uid) return null;
  const requestedDevice = typeof deviceId === 'string' ? deviceId : undefined;
  return <PairedCropStart key={uid} uid={uid} requestedDevice={requestedDevice} returnToDevice={Boolean(requestedDevice && returnTo === 'device')}
      replaceCycleId={requestedDevice && typeof replaceCycleId === 'string' && replaceCycleId ? replaceCycleId : undefined} />;
}

function PairedCropStart({ uid, requestedDevice, returnToDevice, replaceCycleId }: {
  uid: string; requestedDevice?: string; returnToDevice: boolean; replaceCycleId?: string;
}) {
  const router = useRouter();
  const navigation = useNavigation();
  const workspace = useAccountWorkspace();
  const focused = useIsFocused();
  const { directory, refresh, select } = useWorkspaceDevices(workspace, focused);
  const ownedDevices = directory.uid === uid ? directory.devices : [];
  const requested = ownedDevices.find(device => device.deviceId === requestedDevice);
  const replacement = replaceCycleId ? { available: requested?.activeCycleId === replaceCycleId, name: requested?.activeCrop } : undefined;
  const devices = ownedDevices.map(device => ({
    id: device.deviceId, name: device.name, timeZone: device.timeZone,
    occupied: Boolean(device.activeCycleId) && !(replacement?.available && device.deviceId === requestedDevice),
  }));
  const deviceDetails = `/manage-devices/${encodeURIComponent(requestedDevice ?? '')}` as Href;
  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace(returnToDevice ? deviceDetails : '/plants');
  };
  return <CropStartScreen devices={devices} initialDevice={directory.activeDeviceId} fixedDeviceId={requestedDevice}
    replacement={replacement} fromDevice={returnToDevice}
    onBack={goBack}
    loading={directory.uid !== uid || directory.loading} onStart={async (device, draft) => {
      const state = workspace ? directory : useDeviceDirectory.getState();
      const owned = state.uid === uid && state.devices.find(item => item.deviceId === device.id);
      if (!owned) throw new Error('Choose a device from your account.');
      if (replaceCycleId && owned.activeCycleId !== replaceCycleId) throw new Error('The active crop changed. Reopen the device or crop log and try again.');
      if (!replaceCycleId && owned.activeCycleId) throw new Error('This device already has an active crop.');
      const { day, night } = getPlantTargets({ crop: draft.crop });
      const { cycle } = await startDeviceCycle(owned.deviceId, { ...draft, targets: day, nightTargets: night, ...(replaceCycleId && { replaceCycleId }) }, workspace ?? undefined);
      await refresh(uid);
      if (getCoolifySessionUid() !== (workspace?.actorId ?? uid)) return;
      select(owned.deviceId);
      if (!navigation.isFocused()) return;
      if (returnToDevice) goBack();
      else {
        const params = { mode: 'paired', deviceId: owned.deviceId, cycleId: cycle.id };
        if (Platform.OS === 'web') router.navigate({ pathname: '/plants', params });
        else router.dismissTo({ pathname: '/plant-log', params });
      }
    }} />;
}

function CropStartScreen({ devices, initialDevice, fixedDeviceId, loading = false, replacement, fromDevice, onBack, onStart }: {
  devices: SetupDevice[];
  initialDevice?: string | null;
  fixedDeviceId?: string;
  loading?: boolean;
  replacement?: { available: boolean; name?: string | null };
  fromDevice?: boolean;
  onBack: () => void;
  onStart: (device: SetupDevice, values: CropStart) => Promise<void>;
}) {
  const router = useRouter();
  const theme = useThemeColors();
  const primaryText = theme.adapt('#111914', '#FFFFFF');
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [choice, setChoice] = useState<CropChoice>(null);
  const [crop, setCrop] = useState('');
  const [selectedId, selectDevice] = useState<string>();
  const [devicePickerOpen, setDevicePickerOpen] = useState(false);
  const [date, setDate] = useState<string>();
  const [duration, setDuration] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const saving = useRef(false);
  const eligible = devices.filter(item => !item.occupied);
  const fixedDevice = fixedDeviceId ? devices.find(item => item.id === fixedDeviceId) : undefined;
  const device = replacement && !replacement.available ? undefined : fixedDeviceId ? eligible.find(item => item.id === fixedDeviceId)
    : eligible.find(item => item.id === (selectedId ?? initialDevice)) ?? (selectedId ? undefined : eligible[0]);
  const deviceName = fixedDevice?.name || device?.name || (loading ? 'Loading devices…' : 'Choose a device');
  const timeZone = device?.timeZone || defaultTimeZone;
  const today = getFarmDateString(new Date(), timeZone);
  const plantingDate = date ?? today;
  const pageTitle = replacement ? 'Change crop' : fromDevice ? 'Assign crop' : 'Start a crop';
  const submitLabel = replacement || fromDevice ? pageTitle : 'Start growing';

  async function start() {
    if (!device || !crop.trim() || saving.current) return;
    const expectedDays = Number(duration);
    if (!/^\d+$/.test(duration.trim()) || !Number.isSafeInteger(expectedDays) || expectedDays < 1) {
      setError('Enter a positive whole number for the cycle length.');
      return;
    }
    const dateValue = new Date(plantingDate + 'T00:00:00.000Z');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(plantingDate) || !Number.isFinite(dateValue.getTime()) || dateValue.toISOString().slice(0, 10) !== plantingDate) {
      setError('Enter a valid planting date as YYYY-MM-DD.');
      return;
    }
    if (plantingDate > today) {
      setError('The planting date cannot be in the future.');
      return;
    }
    saving.current = true;
    setBusy(true);
    setError('');
    try { await onStart(device, { crop: crop.trim(), plantingDate, expectedDays, timeZone }); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not start this crop. Try again.'); }
    finally { saving.current = false; setBusy(false); }
  }

  return <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" testID="plant-start-screen">
    <PressableScale accessibilityRole="button" onPress={onBack} disabled={busy} style={styles.back}>
      <ArrowLeft size={18} color={theme.accent} />
      <Text style={styles.backText}>{fromDevice ? 'Device details' : 'Plant Logs'}</Text>
    </PressableScale>
    <Text accessibilityRole="header" style={styles.title}>{pageTitle}</Text>
    <View style={styles.form}>
      <CropPicker choice={choice} name={crop} onChangeName={setCrop} disabled={busy} onChoose={(key, name) => {
        setChoice(key);
        setCrop(name);
        setDuration(String(getExpectedCropDays(name) ?? ''));
      }} />
      <View style={styles.field}>
        <Text style={styles.label}>Device</Text>
        <PressableScale accessibilityRole="button" accessibilityLabel={'Device, ' + deviceName}
          accessibilityState={{ expanded: devicePickerOpen }} disabled={Boolean(fixedDeviceId) || busy || loading || !devices.length}
          onPress={() => setDevicePickerOpen(value => !value)} style={[styles.control, styles.deviceControl]}>
          <Cpu size={18} color={theme.accent} />
          <Text style={styles.deviceName} numberOfLines={1}>{deviceName}</Text>
          {loading ? <ActivityIndicator size="small" color={theme.accent} />
            : !fixedDeviceId && <ChevronDown size={17} color={theme.textSecondary} />}
        </PressableScale>
        {!fixedDeviceId && devicePickerOpen && <View style={styles.options}>
          {devices.map(item => <PressableScale key={item.id} accessibilityRole="button" accessibilityLabel={item.name}
            accessibilityState={{ selected: item.id === device?.id }} disabled={busy || item.occupied}
            onPress={() => { selectDevice(item.id); setDevicePickerOpen(false); }}
            style={[styles.option, item.id === device?.id && styles.selected, item.occupied && styles.disabled]}>
            <Text style={styles.deviceName}>{item.name}{item.occupied ? ' · Crop already growing' : ''}</Text>
            {item.id === device?.id && <Check size={17} color={theme.accent} />}
          </PressableScale>)}
        </View>}
        {!loading && !devices.length && <PressableScale accessibilityRole="button" onPress={() => router.navigate('/settings')} style={styles.back}>
          <Text style={styles.backText}>Set up a device in Settings</Text>
        </PressableScale>}
        {!loading && fixedDeviceId && !fixedDevice && <Text style={styles.support}>This device is unavailable for your account.</Text>}
        {!loading && !replacement && fixedDevice?.occupied && <Text style={styles.support}>Harvest this device’s active crop before starting another.</Text>}
        {!loading && !fixedDeviceId && devices.length > 0 && !eligible.length && <Text style={styles.support}>Harvest an active crop before starting another on that device.</Text>}
      </View>
      {!loading && replacement && (replacement.available ? <Text style={styles.support}>
        This ends the {replacement.name || 'current'} crop cycle. Its readings and notes stay in Plant Logs.
      </Text> : <Text role="alert" style={styles.error}>The active crop changed. Return to Manage devices and reopen this form.</Text>)}
      <View style={styles.field}>
        <Text style={styles.label}>Planting date</Text>
        <TextInput accessibilityLabel="Planting date" placeholder="YYYY-MM-DD" placeholderTextColor={theme.textMuted}
          value={plantingDate} onChangeText={setDate} autoCapitalize="none" autoCorrect={false} maxLength={10}
          editable={!busy} style={styles.control} />
      </View>
      <View style={styles.field}>
        <Text style={styles.label}>Expected cycle length (days)</Text>
        <TextInput accessibilityLabel="Expected cycle length (days)" placeholder="Days to harvest" placeholderTextColor={theme.textMuted}
          keyboardType="number-pad" value={duration} onChangeText={setDuration} editable={!busy} style={styles.control} />
      </View>
      <Text style={styles.support}>{choice === 'custom' && !getExpectedCropDays(crop)
        ? 'This crop uses general sensor ranges.' : 'Sensor ranges are applied automatically for your crop.'}</Text>
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      <PressableScale accessibilityRole="button" onPress={start} disabled={busy || loading || !device || !crop.trim()}
        style={[styles.start, (busy || loading || !device || !crop.trim()) && styles.disabled]}>
        {busy ? <ActivityIndicator size="small" color={primaryText} /> : <Sprout size={18} color={primaryText} />}
        <Text style={styles.startText}>{busy ? 'Saving…' : submitLabel}</Text>
      </PressableScale>
    </View>
  </ScrollView>;
}

function createStyles(theme: ReturnType<typeof useThemeColors>) {
  return StyleSheet.create({
    screen: { flex: 1 },
    content: { width: '100%', maxWidth: 620, alignSelf: 'center', padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.sm },
    back: { minHeight: 44, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    backText: { ...typography.bodySmall, color: theme.accent, fontWeight: '700' },
    title: { ...typography.h1, fontFamily: Platform.select({ web: 'Fraunces, Georgia, serif', ios: 'Georgia', android: 'serif' }), color: theme.text },
    form: { gap: spacing.md, borderRadius: borderRadius.xl, padding: spacing.md, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.surface },
    field: { gap: spacing.xs },
    label: { ...typography.bodySmall, color: theme.text, fontWeight: '700' },
    control: { ...typography.body, color: theme.text, minHeight: 44, borderRadius: borderRadius.md, borderWidth: 1, borderColor: theme.borderStrong, paddingHorizontal: spacing.sm },
    deviceControl: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    deviceName: { ...typography.bodySmall, color: theme.text, flex: 1 },
    options: { borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.md, backgroundColor: theme.surfaceLight, padding: spacing.xs },
    option: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.sm, borderRadius: borderRadius.sm },
    selected: { backgroundColor: theme.surface },
    support: { ...typography.bodySmall, color: theme.textSecondary },
    start: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, borderRadius: borderRadius.md, backgroundColor: theme.primary },
    startText: { ...typography.body, color: theme.adapt('#111914', '#FFFFFF'), fontWeight: '700' },
    disabled: { opacity: 0.55 },
    error: { ...typography.bodySmall, color: theme.danger },
  });
}
