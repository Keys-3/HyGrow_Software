import { useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Platform, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SlidersHorizontal } from 'lucide-react-native';
import { PressableScale } from '../../src/components/PressableScale';
import { SettingsCard, SettingsPage } from '../../src/components/SettingsLayout';
import { useOpenDeviceScreen } from '../../src/components/transitions/ScreenTransitionProvider';
import { refreshOwnedDevices, saveOwnedDeviceTargets, useDeviceDirectory } from '../../src/store/deviceDirectory';
import { borderRadius, spacing, typography, useThemeColors } from '../../src/theme/theme';
import { SENSOR_CONFIG } from '../../src/utils/constants';
import { SENSOR_CHANNELS } from '../../src/utils/sensorPreferences';

const channels = Object.keys(SENSOR_CHANNELS);
const limits = {
  temperature: [-80, 150], humidity: [0, 100], ph: [0, 14], tds: [0, 1000000],
  waterLevel: [0, 100], lightIntensity: [0, 10000000], vpd: [0, 100], waterTemp: [-80, 150],
};
const decimal = /^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:e[+-]?\d+)?$/i;

function initialRanges(targets) {
  return Object.fromEntries(channels.map(key => [key, {
    min: targets?.[key]?.min?.toString() ?? '', max: targets?.[key]?.max?.toString() ?? '',
  }]));
}

function readRanges(fields) {
  const targets = {};
  const errors = {};
  for (const key of channels) {
    const minText = fields[key].min.trim();
    const maxText = fields[key].max.trim();
    if (!minText && !maxText) continue;
    const min = Number(minText.replace(',', '.'));
    const max = Number(maxText.replace(',', '.'));
    const [lowest, highest] = limits[key];
    if (!decimal.test(minText) || !decimal.test(maxText) || !Number.isFinite(min) || !Number.isFinite(max)) {
      errors[key] = 'Enter a number for both limits.';
    } else if (min > max) {
      errors[key] = 'Minimum must be at or below maximum.';
    } else if (min < lowest || max > highest) {
      errors[key] = `Enter limits from ${lowest} to ${highest}.`;
    } else {
      targets[key] = { min, max };
    }
  }
  return { targets, errors };
}

export default function DeviceThresholdsScreen() {
  const router = useRouter();
  const openDeviceScreen = useOpenDeviceScreen();
  const { deviceId, returnTo } = useLocalSearchParams();
  const theme = useThemeColors();
  const styles = createStyles(theme);
  const { uid, devices, loading, confirmed, error } = useDeviceDirectory();
  const device = typeof deviceId === 'string' ? devices.find(device => device.deviceId === deviceId) : undefined;
  const waiting = typeof deviceId === 'string' && !device && (loading || (!confirmed && !error));
  const fromDashboard = returnTo === 'dashboard';
  const fallback = fromDashboard ? '/dashboard' : '/manage-devices';

  return <SettingsPage title="Adjust thresholds" onBack={() => router.canGoBack() ? router.back() : router.replace(fallback)}
    backLabel={fromDashboard ? 'Dashboard' : 'Manage devices'} testID="device-thresholds-page">
    {device && <SettingsCard style={styles.context}>
      <View style={styles.contextIcon}><SlidersHorizontal size={20} color={theme.primary} /></View>
      <View style={styles.contextCopy}>
        <Text style={styles.deviceName}>{device.name}</Text>
        <Text style={styles.secondary}>{device.activeCrop ?? 'No active crop'}</Text>
      </View>
    </SettingsCard>}
    {device?.activeCycleId ? <ThresholdForm key={`${uid}:${device.deviceId}:${device.ownershipEpoch}:${device.activeCycleId}`} device={device} /> : (
      <SettingsCard style={styles.notice}>
        {waiting ? <ActivityIndicator color={theme.primary} accessibilityLabel="Loading device" /> : (
          <>
            <Text accessibilityRole="header" style={styles.fieldTitle}>{device ? 'Choose a crop first' : error ? 'Could not load the device' : 'Device unavailable'}</Text>
            <Text style={styles.secondary}>{device ? 'Start a crop on this device to set its sensor alert ranges.'
              : error ?? 'This device could not be found in your account.'}</Text>
            {(device || error) && <PressableScale accessibilityRole="button" style={styles.button}
              onPress={() => device ? openDeviceScreen('/plant-log', device.deviceId) : void refreshOwnedDevices()}>
              <Text style={styles.buttonText}>{device ? 'Choose crop' : 'Retry'}</Text>
            </PressableScale>}
          </>
        )}
      </SettingsCard>
    )}
  </SettingsPage>;
}

function ThresholdForm({ device }) {
  const theme = useThemeColors();
  const styles = createStyles(theme);
  const { width } = useWindowDimensions();
  const [fields, setFields] = useState(() => initialRanges(device.activeTargets));
  const [errors, setErrors] = useState({});
  const [status, setStatus] = useState(null);
  const [saving, setSaving] = useState(false);
  const sending = useRef(false);
  const savedRanges = initialRanges(device.activeTargets);
  const dirty = channels.some(key => fields[key].min !== savedRanges[key].min || fields[key].max !== savedRanges[key].max);

  function change(key, bound, value) {
    setFields(current => ({ ...current, [key]: { ...current[key], [bound]: value } }));
    setErrors(current => ({ ...current, [key]: undefined }));
    setStatus(null);
  }

  async function save() {
    if (sending.current || !dirty) return;
    Keyboard.dismiss();
    const validated = readRanges(fields);
    setErrors(validated.errors);
    if (Object.keys(validated.errors).length) {
      setStatus({ text: 'Check the highlighted ranges.', error: true });
      return;
    }

    sending.current = true;
    setSaving(true);
    setStatus(null);
    try {
      const cycle = await saveOwnedDeviceTargets(device.deviceId, device.activeCycleId, device.ownershipEpoch, validated.targets);
      setFields(initialRanges(cycle.targets));
      setStatus({ text: 'Thresholds saved.' });
    } catch (error) {
      setStatus({ text: error instanceof Error ? error.message : 'Could not save thresholds. Try again.', error: true });
      if (error?.status === 409 || error?.status === 404) void refreshOwnedDevices();
    } finally {
      sending.current = false;
      setSaving(false);
    }
  }

  return <View style={styles.form}>
    <Text style={styles.secondary}>Leave both limits empty to turn off alerts for that sensor.</Text>
    <View style={[styles.ranges, width >= 800 && styles.rangesWide]}>
      {channels.map(key => {
        const label = SENSOR_CHANNELS[key];
        const unit = SENSOR_CONFIG[key].unit;
        return <SettingsCard key={key} style={[styles.range, width >= 800 && styles.rangeWide]}>
          <Text accessibilityRole="header" style={styles.fieldTitle}>{label}{unit ? ` (${unit})` : ''}</Text>
          <View style={styles.inputs}>
            {['min', 'max'].map(bound => {
              const boundLabel = bound === 'min' ? 'Minimum' : 'Maximum';
              return <View style={styles.field} key={bound}>
                <Text style={styles.secondary}>{boundLabel}</Text>
                <TextInput accessibilityLabel={`${label} ${boundLabel.toLowerCase()}`} testID={`threshold-${key}-${bound}`}
                  autoCorrect={false} keyboardType={Platform.OS === 'ios' && limits[key][0] < 0 ? 'numbers-and-punctuation' : 'numeric'}
                  value={fields[key][bound]} onChangeText={value => change(key, bound, value)} editable={!saving}
                  style={[styles.input, errors[key] && styles.invalid]} />
              </View>;
            })}
          </View>
          {errors[key] && <Text accessibilityRole="alert" style={styles.error}>{errors[key]}</Text>}
        </SettingsCard>;
      })}
    </View>
    {status && <Text accessibilityRole={status.error ? 'alert' : undefined} accessibilityLiveRegion="polite"
      style={status.error ? styles.error : styles.secondary}>{status.text}</Text>}
    <PressableScale accessibilityRole="button" accessibilityState={{ busy: saving }} testID="save-device-thresholds" disabled={saving || !dirty}
      style={[styles.button, (saving || !dirty) && styles.disabled]} onPress={save}>
      <Text style={styles.buttonText}>{saving ? 'Saving…' : 'Save thresholds'}</Text>
    </PressableScale>
  </View>;
}

const createStyles = theme => StyleSheet.create({
  context: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, marginBottom: spacing.lg },
  contextIcon: { width: 42, height: 42, borderRadius: borderRadius.md, backgroundColor: theme.activeTint, alignItems: 'center', justifyContent: 'center' },
  contextCopy: { flex: 1, minWidth: 0, gap: spacing.xs },
  deviceName: { ...typography.h3, color: theme.text },
  secondary: { ...typography.bodySmall, color: theme.textSecondary },
  notice: { gap: spacing.sm, padding: spacing.md },
  form: { gap: spacing.md },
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
  button: { paddingHorizontal: spacing.md, minHeight: 44, alignSelf: 'flex-start', alignItems: 'center', justifyContent: 'center',
    borderRadius: borderRadius.md, backgroundColor: theme.action },
  buttonText: { ...typography.bodySmall, fontWeight: '700', color: theme.actionText, textAlign: 'center', includeFontPadding: false },
  disabled: { opacity: 0.55 },
});
