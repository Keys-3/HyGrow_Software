import { useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Platform, StyleSheet, Switch, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { Check, Moon, SlidersHorizontal, Sun } from 'lucide-react-native';
import { PressableScale } from '../../src/components/PressableScale';
import SensorRangeSlider from '../../src/components/SensorRangeSlider';
import { deviceCropTargetsAt, getPlantTargets, LIGHT_SENSOR_MAX } from '../../src/utils/plantThresholds';
import useSensorData from '../../src/hooks/useSensorData';
import { SettingsCard, SettingsPage } from '../../src/components/SettingsLayout';
import { useOpenDeviceScreen } from '../../src/components/transitions/ScreenTransitionProvider';
import { managedSetId, saveOwnedDeviceTargets } from '../../src/store/deviceDirectory';
import { useAccountWorkspace } from '../../src/components/AccountWorkspace';
import { useWorkspaceDevices } from '../../src/hooks/useWorkspaceDevices';
import { useWorkspaceTelemetry } from '../../src/hooks/useWorkspaceTelemetry';
import { freshness } from '../../src/utils/telemetry';
import { updateDeviceCycleTargets } from '../../src/services/ownedDevices';
import { borderRadius, buttonLabelAlignment, spacing, typography, useThemeColors } from '../../src/theme/theme';
import { SENSOR_CONFIG } from '../../src/utils/constants';
import { readSensorHardware } from '../../src/utils/sensorHardware';
import { SENSOR_CHANNELS } from '../../src/utils/sensorPreferences';

const channels = Object.keys(SENSOR_CHANNELS);
const optimalColor = '#16803C';
const warningColor = '#FACC15';
const limits = {
  temperature: [-80, 150], humidity: [0, 100], ph: [0, 14], tds: [0, 1000000],
  waterLevel: [0, 100], lightIntensity: [0, LIGHT_SENSOR_MAX], vpd: [0, 100], waterTemp: [-80, 150],
};
const scale = {
  temperature: [0, 45, 0.5], humidity: [0, 100, 1], ph: [3, 10, 0.1], tds: [0, 3000, 25],
  waterLevel: [0, 100, 1], lightIntensity: [0, LIGHT_SENSOR_MAX, 25], vpd: [0, 3, 0.05], waterTemp: [0, 45, 0.5],
};
const boundaryLabels = ['Warning starts', 'Optimal starts', 'Optimal ends', 'Warning ends'];
const fieldNames = ['warningMin', 'min', 'max', 'warningMax'];
const decimal = /^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/;
const lowerLimits = [0, 1];
const upperLimits = [2, 3];
const allLimits = [0, 1, 2, 3];
const editableLimits = (key, period) => key === 'waterLevel' || (key === 'lightIntensity' && period === 'day') ? lowerLimits
  : key === 'lightIntensity' ? upperLimits : allLimits;

function toValues(range, key, period) {
  const [lo, hi] = limits[key];
  const margin = Math.max(0.01, range.max - range.min) * 0.25;
  const values = [Math.max(lo, range.warningMin ?? range.min - margin), range.min, range.max, Math.min(hi, range.warningMax ?? range.max + margin)];
  const editable = editableLimits(key, period);
  return values.map((value, index) => editable.includes(index) ? Number(value.toFixed(2)) : index < 2 ? lo : hi);
}

function makeFields(targets, period) {
  return Object.fromEntries(channels.map(key => [key, { enabled: Boolean(targets?.[key]),
    values: targets?.[key] ? toValues(targets[key], key, period).map(String) : [] }]));
}

function initialRanges(device) {
  const { day, night } = deviceCropTargetsAt({ crop: device.activeCrop, timeZone: device.timeZone,
    targets: device.activeTargets, nightTargets: device.activeNightTargets });
  return { day: makeFields(day, 'day'), night: makeFields(night, 'night') };
}

const parseValues = input => input.values.map(value => decimal.test(value.trim()) ? Number(value.replace(',', '.')) : NaN);
const ordered = (values, key) => values.length === 4 && values.every(Number.isFinite) && values[0] >= limits[key][0] &&
  values[3] <= limits[key][1] && values.every((value, index) => !index || value >= values[index - 1]);

function readRanges(fields, period) {
  const targets = {};
  const errors = {};
  for (const key of channels) {
    if (!fields[key].enabled) continue;
    const values = parseValues(fields[key]);
    if (!ordered(values, key)) errors[period + key] = 'Enter limits in order, from lowest to highest, within the sensor range.';
    else targets[key] = Object.fromEntries(fieldNames.map((name, index) => [name, values[index]]));
  }
  return { targets, errors };
}

export default function DeviceThresholdsScreen() {
  const router = useRouter();
  const openDeviceScreen = useOpenDeviceScreen();
  const { deviceId, returnTo } = useLocalSearchParams();
  const theme = useThemeColors();
  const styles = createStyles(theme);
  const workspace = useAccountWorkspace();
  const focused = useIsFocused();
  const { directory, refresh } = useWorkspaceDevices(workspace, focused);
  const { uid, devices, loading, error, activeDeviceId } = directory;
  const confirmed = directory.confirmed ?? (!loading && !error);
  const requestedDeviceId = typeof deviceId === 'string' ? deviceId : workspace ? activeDeviceId : undefined;
  const device = devices.find(device => device.deviceId === requestedDeviceId);
  const waiting = Boolean(workspace || requestedDeviceId) && !device && (loading || (!confirmed && !error));
  const fromDashboard = returnTo === 'dashboard';
  const fromSettings = returnTo === 'settings';
  const fallback = fromDashboard ? '/dashboard' : fromSettings ? { pathname: '/settings', params: { section: 'sensors' } } : '/manage-devices';

  return <SettingsPage title="Adjust thresholds" onBack={() => router.canGoBack() ? router.back() : router.replace(fallback)}
    backLabel={fromDashboard ? 'Dashboard' : fromSettings ? 'Sensor customization' : 'Manage devices'} testID="device-thresholds-page">
    {device && <SettingsCard style={styles.context}>
      <View style={styles.contextIcon}><SlidersHorizontal size={20} color={theme.accent} /></View>
      <View style={styles.contextCopy}>
        <Text style={styles.deviceName}>{device.name}</Text>
        <Text style={styles.secondary}>{device.activeCrop ?? 'No active crop'}</Text>
      </View>
      <PressableScale accessibilityRole="button" style={styles.manageBoard}
        onPress={() => router.push({ pathname: '/manage-devices/[deviceId]', params: { deviceId: device.deviceId, view: 'hardware', returnTo: 'thresholds' } })}>
        <Text style={styles.manageBoardText}>Manage sensors</Text>
      </PressableScale>
    </SettingsCard>}
    {device?.activeCycleId ? <ThresholdForm key={`${uid}:${device.deviceId}:${device.ownershipEpoch}:${device.activeCycleId}`} device={device} refresh={refresh} workspace={workspace} focused={focused} /> : (
      <SettingsCard style={styles.notice}>
        {waiting ? <ActivityIndicator color={theme.accent} accessibilityLabel="Loading device" /> : (
          <>
            <Text accessibilityRole="header" style={styles.fieldTitle}>{device ? 'Choose a crop first' : error ? 'Could not load the device' : 'Device unavailable'}</Text>
            <Text style={styles.secondary}>{device ? 'Start a crop on this device to set its sensor alert ranges.'
              : error ?? 'This device could not be found in your account.'}</Text>
            {(device || error) && <PressableScale accessibilityRole="button" style={styles.button}
              onPress={() => device ? openDeviceScreen('/plant-log', device.deviceId) : void refresh()}>
              <Text style={styles.buttonText}>{device ? 'Choose crop' : 'Retry'}</Text>
            </PressableScale>}
          </>
        )}
      </SettingsCard>
    )}
  </SettingsPage>;
}

function ThresholdForm({ device, refresh, workspace, focused }) {
  const theme = useThemeColors();
  const styles = createStyles(theme);
  const { width } = useWindowDimensions();
  const { current, stale: ownStale } = useSensorData(workspace ? null : managedSetId(device.deviceId));
  const scoped = useWorkspaceTelemetry(workspace, device.deviceId, focused);
  const reading = workspace ? scoped.current : current?.deviceId === device.deviceId ? current : null;
  const stale = workspace ? !reading || freshness(reading).stale : ownStale;
  const compactControls = width < 600;
  const preset = getPlantTargets({ crop: device.activeCrop });
  const saved = useMemo(() => initialRanges(device), [device.activeCrop, device.timeZone, device.activeTargets, device.activeNightTargets]);
  const [draft, setDraft] = useState(null);
  const [period, setPeriod] = useState('day');
  const [presetRevision, setPresetRevision] = useState(0);
  const [errors, setErrors] = useState({});
  const [status, setStatus] = useState(null);
  const [saving, setSaving] = useState(false);
  const sending = useRef(false);
  const fields = draft ?? saved;
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(saved);
  const hardware = Object.fromEntries(channels.map(key => [key, readSensorHardware(reading, key, stale)]));
  const deviceSensorOff = key => hardware[key].state === 'off' && !hardware[key].lastReported;

  function change(key, value) {
    if (deviceSensorOff(key)) return;
    setDraft(current => ({ ...(current ?? saved), [period]: { ...(current ?? saved)[period], [key]: value } }));
    setErrors(current => ({ ...current, [period + key]: undefined }));
    setStatus(null);
  }

  async function save() {
    if (sending.current || !dirty) return;
    Keyboard.dismiss();
    const day = readRanges(fields.day, 'day');
    const night = readRanges(fields.night, 'night');
    const invalid = { ...day.errors, ...night.errors };
    setErrors(invalid);
    if (Object.keys(invalid).length) {
      setPeriod(Object.keys(day.errors).length ? 'day' : 'night');
      setStatus({ text: 'Check the highlighted ranges.', error: true });
      return;
    }
    sending.current = true;
    setSaving(true);
    setStatus(null);
    try {
      if (workspace) {
        await updateDeviceCycleTargets(device.deviceId, device.activeCycleId, device.ownershipEpoch, day.targets, night.targets, workspace);
        await refresh();
      } else {
        await saveOwnedDeviceTargets(device.deviceId, device.activeCycleId, device.ownershipEpoch, day.targets, night.targets);
      }
      setDraft(null);
      setStatus({ text: 'Thresholds saved.' });
    } catch (error) {
      setStatus({ text: error instanceof Error ? error.message : 'Could not save thresholds. Try again.', error: true });
      if (error?.status === 409 || error?.status === 404) void refresh();
    } finally {
      sending.current = false;
      setSaving(false);
    }
  }

  const trackColors = [theme.danger, warningColor, optimalColor, warningColor, theme.danger];
  const buttonText = theme.adapt('#151515', '#FFFFFF');

  return <View style={styles.form}>
    <View style={[styles.toolbar, compactControls && styles.stackedToolbar]}>
      <View style={[styles.periods, compactControls && styles.stretchPeriods]} accessibilityLabel="Target period">
        {[[Sun, 'day', 'Day', '06:00–18:00'], [Moon, 'night', 'Night', '18:00–06:00']].map(([Icon, choice, label, hours]) =>
          <PressableScale key={choice} accessibilityRole="button" accessibilityLabel={label + ' · ' + hours}
            accessibilityState={{ selected: period === choice }} onPress={() => setPeriod(choice)}
            style={[styles.periodButton, compactControls && styles.stretchPeriod, period === choice && styles.selectedPeriod]}>
            <Icon size={16} color={choice === 'day' ? theme.warningDark : theme.info} aria-hidden />
            {compactControls ? <View>
              <Text style={[styles.fieldTitle, styles.periodLabel]}>{label}</Text>
              <Text style={[styles.secondary, styles.periodLabel]}>{hours}</Text>
            </View> : <Text style={styles.fieldTitle}>{label} · {hours}</Text>}
          </PressableScale>)}
      </View>
      <PressableScale accessibilityRole="button" style={[styles.periodButton, compactControls && styles.presetButton]} disabled={saving} onPress={() => {
        const next = { day: makeFields(preset.day, 'day'), night: makeFields(preset.night, 'night') };
        for (const key of channels.filter(deviceSensorOff)) {
          next.day[key] = fields.day[key];
          next.night[key] = fields.night[key];
        }
        setDraft(next);
        setPresetRevision(value => value + 1);
        setErrors({});
        setStatus({ text: 'Crop presets loaded. Save to apply.' });
      }}><Text style={styles.fieldTitle}>Use crop presets</Text></PressableScale>
    </View>
    <View style={styles.help}>
      <Text style={styles.secondary}>{device.timeZone || 'Asia/Kolkata'} · Drag a boundary or enter its value.</Text>
      <Text style={styles.secondary}>Board status comes from sensor readings. Range alerts apply to this time period.</Text>
    </View>
    {period === 'night' && device.activeNightTargets == null && <Text style={styles.secondary}>
      This crop cycle uses preset night limits for enabled air and light sensors.
    </Text>}
    <View style={styles.legendRow}>
      {[['Optimal', optimalColor], ['Warning', warningColor], ['Critical', theme.danger]].map(([label, color]) =>
        <View key={label} style={styles.legend}><View style={[styles.legendDot, { backgroundColor: color }]} /><Text style={styles.secondary}>{label}</Text></View>)}
    </View>
    <View style={[styles.ranges, width >= 900 && styles.rangesWide]}>
      {channels.map(key => {
        const label = SENSOR_CHANNELS[key];
        const unit = SENSOR_CONFIG[key].unit;
        const input = fields[period][key];
        const boardStatus = hardware[key];
        const boardOff = deviceSensorOff(key);
        const allowed = editableLimits(key, period);
        const fallback = toValues(preset[period][key], key, period);
        const parsed = parseValues(input);
        const values = ordered(parsed, key) ? parsed : fallback;
        const bounds = [Math.min(scale[key][0], values[0]), Math.max(scale[key][1], values[3])];
        return <SettingsCard key={key} style={[styles.range, width >= 900 && styles.rangeWide]}>
          <View style={styles.sensorHeader}>
            <Text accessibilityRole="header" style={[styles.fieldTitle, styles.sensorName]}>{label}{unit ? ' (' + unit + ')' : ''}</Text>
            <View style={styles.boardBadge}>
              <Text testID={'threshold-hardware-' + key} style={[
                styles.boardBadgeText,
                { color: boardStatus.state === 'on' ? theme.successDark : boardStatus.state === 'off' ? theme.warningDark : theme.textSecondary },
              ]}>{boardStatus.state === 'unknown' ? 'Board unknown'
                : boardStatus.lastReported ? 'Last reported: ' + boardStatus.label : 'Board ' + boardStatus.label}</Text>
            </View>
          </View>
          <View style={styles.rangeAlerts}>
            <Text style={styles.secondary}>Range alerts</Text>
            <Switch accessibilityLabel={label + ' range alerts'} value={input.enabled} disabled={saving || boardOff}
              trackColor={{ false: theme.borderStrong, true: theme.adapt(theme.borderStrong, '#9ABEB6') }}
              thumbColor={input.enabled ? theme.accent : theme.textMuted}
              onValueChange={enabled => change(key, { enabled, values: enabled && !input.values.length ? fallback.map(String) : input.values })} />
          </View>
          {boardOff && <Text style={styles.secondary}>Saved limits stay in place while the board sensor is off.</Text>}
          {key === 'waterLevel' && <Text style={styles.secondary}>Low reservoir level only</Text>}
          {key === 'lightIntensity' && <Text style={styles.secondary}>{period === 'day' ? 'Low light' : 'Excess light'} · 0–3,500 lux</Text>}
          {input.enabled && <>
            <SensorRangeSlider motionKey={period + ':' + presetRevision} name={label} values={values} bounds={bounds} editable={allowed} step={scale[key][2]}
              colors={trackColors}
              disabled={saving || boardOff} onChange={(index, raw, step) => {
                const lower = values[index - 1] ?? bounds[0];
                const upper = values[index + 1] ?? bounds[1];
                const next = [...values];
                next[index] = Math.max(lower, Math.min(upper, Number((Math.round(raw / step) * step).toFixed(2))));
                change(key, { enabled: true, values: next.map(String) });
              }} />
            <View style={styles.inputs}>
              {allowed.map(index => <View style={styles.field} key={index}>
                <Text style={styles.secondary}>{boundaryLabels[index]}</Text>
                <TextInput accessibilityLabel={label + ' ' + boundaryLabels[index].toLowerCase()}
                  testID={'threshold-' + key + '-' + fieldNames[index]}
                  keyboardType={Platform.OS === 'ios' && limits[key][0] < 0 ? 'numbers-and-punctuation' : 'numeric'}
                  value={input.values[index]} onChangeText={value => {
                    const next = [...input.values]; next[index] = value;
                    change(key, { enabled: true, values: next });
                  }} editable={!saving && !boardOff} style={[styles.input, errors[period + key] && styles.invalid]} />
              </View>)}
            </View>
          </>}
          {errors[period + key] && <Text accessibilityRole="alert" style={styles.error}>{errors[period + key]}</Text>}
        </SettingsCard>;
      })}
    </View>
    {status && <Text accessibilityRole={status.error ? 'alert' : undefined} accessibilityLiveRegion="polite"
      style={status.error ? styles.error : styles.secondary}>{status.text}</Text>}
    <PressableScale accessibilityRole="button" accessibilityState={{ busy: saving, disabled: saving || !dirty }}
      testID="save-device-thresholds" disabled={saving || !dirty}
      style={[styles.button, styles.saveButton, (saving || !dirty) && styles.disabled]} onPress={save}>
      {saving ? <ActivityIndicator size="small" color={buttonText} /> : <Check size={18} color={buttonText} aria-hidden />}
      <Text style={styles.buttonText}>{saving ? 'Saving…' : 'Save thresholds'}</Text>
    </PressableScale>
  </View>;
}

const createStyles = theme => StyleSheet.create({
  context: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, marginBottom: spacing.lg },
  contextIcon: { width: 42, height: 42, borderRadius: borderRadius.md, backgroundColor: theme.activeTint, alignItems: 'center', justifyContent: 'center' },
  contextCopy: { flex: 1, minWidth: 0, gap: spacing.xs },
  manageBoard: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: theme.borderStrong,
    borderRadius: borderRadius.md, paddingHorizontal: spacing.sm },
  manageBoardText: { ...typography.bodySmall, ...buttonLabelAlignment, color: theme.accent, fontWeight: '700' },
  deviceName: { ...typography.h3, color: theme.text },
  secondary: { ...typography.bodySmall, color: theme.textSecondary },
  notice: { gap: spacing.sm, padding: spacing.md },
  form: { gap: spacing.md },
  help: { gap: spacing.xs },
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  stackedToolbar: { flexDirection: 'column', alignItems: 'stretch' },
  periods: { flexDirection: 'row', gap: spacing.sm },
  stretchPeriods: { alignSelf: 'stretch' },
  stretchPeriod: { flex: 1, minWidth: 0, minHeight: 54 },
  periodLabel: { textAlign: 'center' },
  presetButton: { alignSelf: 'stretch' },
  periodButton: { minHeight: 44, paddingHorizontal: spacing.sm, flexDirection: 'row', alignItems: 'center',
    justifyContent: 'center', gap: spacing.xs, borderRadius: borderRadius.sm, borderColor: theme.border, borderWidth: 1, backgroundColor: theme.surface },
  selectedPeriod: { borderColor: theme.accent },
  legendRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 5, marginRight: spacing.sm },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  sensorHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  sensorName: { flex: 1, minWidth: 0 },
  boardBadge: { backgroundColor: theme.surfaceLight, borderRadius: borderRadius.sm, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, maxWidth: '54%' },
  boardBadgeText: { ...typography.caption, fontWeight: '700', textAlign: 'center' },
  rangeAlerts: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  ranges: { gap: spacing.sm },
  rangesWide: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  range: { gap: spacing.sm, padding: spacing.md, minWidth: 0 },
  rangeWide: { flexBasis: '46%', flexGrow: 1 },
  fieldTitle: { ...typography.body, fontWeight: '700', color: theme.text },
  inputs: { flexDirection: 'row', gap: spacing.sm },
  field: { flex: 1, minWidth: 0, gap: spacing.xs },
  input: { ...typography.body, minHeight: 44, color: theme.text, borderRadius: borderRadius.md,
    borderWidth: 1, borderColor: theme.borderStrong, backgroundColor: theme.surfaceLight, paddingHorizontal: spacing.sm },
  invalid: { borderColor: theme.danger },
  error: { ...typography.bodySmall, color: theme.danger },
  button: { minHeight: 44, maxWidth: '100%', alignSelf: 'center', flexDirection: 'row', alignItems: 'center',
    justifyContent: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
    borderRadius: borderRadius.md, backgroundColor: theme.primary },
  saveButton: { width: 280, minHeight: 52, paddingHorizontal: spacing.lg },
  buttonText: { ...typography.body, ...buttonLabelAlignment, fontWeight: '700', color: theme.adapt('#151515', '#FFFFFF'), flexShrink: 1 },
  disabled: { opacity: 0.55 },
});
