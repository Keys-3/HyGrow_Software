import { useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { ArrowLeft, Check, ChevronDown, Cpu, Sprout, X } from 'lucide-react-native';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PageScrollView } from '../../../src/components/layout/PageScrollView';
import { PressableScale } from '../../../src/components/PressableScale';
import useSensorData from '../../../src/hooks/useSensorData';
import { captureAuthSession } from '../../../src/services/authHeaders';
import { buildGrowthInput, GROWTH_SENSOR_FIELDS, predictGrowth } from '../../../src/services/growthPrediction';
import { managedSetId, refreshOwnedDevices, useDeviceDirectory } from '../../../src/store/deviceDirectory';
import useAppStore from '../../../src/store/useAppStore';
import { borderRadius, buttonLabelAlignment, spacing, typography, useThemeColors } from '../../../src/theme/theme';
import { buildYieldReadings } from '../../../src/utils/yieldInputs';

const sourceLabels = { device: 'Live reading', target: 'Device target', crop: 'Crop reference', category: 'General reference', entered: 'Entered' };

export default function YieldScreen() {
  const router = useRouter();
  const uid = useAppStore(state => state.user?.id);
  const directory = useDeviceDirectory();
  const devices = directory.uid === uid ? directory.devices : [];
  const [selection, setSelection] = useState(null);
  const [choosing, setChoosing] = useState(false);
  const closePicker = useRef(null);
  const preferred = selection?.uid === uid ? selection.deviceId : directory.activeDeviceId;
  const device = devices.find(item => item.deviceId === preferred) ?? devices[0];
  const theme = useThemeColors();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const styles = makeStyles(theme, width >= 900);
  const loading = !device && (!directory.error && (!directory.confirmed || directory.loading));

  const dismissPicker = () => setChoosing(false);

  return <PageScrollView testID="yield-prediction-page" contentContainerStyle={styles.page}>
    <View style={styles.intro}>
      <PressableScale accessibilityRole="button" accessibilityLabel="Back to AI Tools" onPress={() => router.dismissTo('/ai')} style={styles.back}>
        <ArrowLeft size={17} color={theme.primary} /><Text style={styles.link}>AI Tools</Text>
      </PressableScale>
      <Text role="heading" aria-level={1} style={styles.title}>Yield Prediction</Text>
      <Text style={styles.secondary}>Estimate when your crop may be ready.</Text>
    </View>
    <View style={styles.card}>
      <Text role="heading" aria-level={2} style={styles.heading}>Device</Text>
      {device ? (
        <PressableScale accessibilityRole="button" accessibilityLabel="Select device" accessibilityState={{ expanded: choosing }}
          onPress={() => setChoosing(true)} style={styles.deviceRow}>
          <View style={styles.icon}><Cpu size={19} color={theme.primary} /></View>
          <View style={styles.copy}><Text style={styles.bold}>{device.name}</Text><Text style={styles.secondary}>{device.activeCrop || 'No active crop'}</Text></View>
          <ChevronDown size={17} color={theme.primary} />
        </PressableScale>
      ) : loading ? <ActivityIndicator accessibilityLabel="Loading devices" color={theme.primary} /> : <>
        <Text accessibilityRole={directory.error ? 'alert' : undefined} style={styles.secondary}>{directory.error || 'Pair a device to estimate a harvest.'}</Text>
        <Action label={directory.error ? 'Retry device list' : 'Manage devices'} styles={styles}
          onPress={() => directory.error ? refreshOwnedDevices() : router.push('/manage-devices')} />
      </>}
    </View>
    {device && (device.activeCrop ? <YieldEstimate key={`${uid}:${device.deviceId}:${device.ownershipEpoch}:${device.activeCycleId}:${device.activeCrop}`}
      device={device} uid={uid} styles={styles} theme={theme} /> : <View style={styles.card}>
      <Text role="heading" aria-level={2} style={styles.heading}>Start a crop</Text>
      <Text style={styles.secondary}>Assign a crop to {device.name} to load its growing targets.</Text>
      <Action label="Start a crop" styles={styles} onPress={() => router.push({ pathname: '/plant-start', params: { deviceId: device.deviceId } })} />
    </View>)}
    <Modal visible={choosing && Boolean(device)} transparent statusBarTranslucent navigationBarTranslucent animationType="fade"
      accessibilityLabel="Select device" onShow={() => closePicker.current?.focus?.()} onRequestClose={dismissPicker}>
      <View style={[styles.pickerOverlay, {
        paddingTop: Math.max(spacing.md, insets.top), paddingRight: Math.max(spacing.md, insets.right),
        paddingBottom: Math.max(spacing.md, insets.bottom), paddingLeft: Math.max(spacing.md, insets.left),
      }]}>
        <Pressable style={StyleSheet.absoluteFill} accessible={false} accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants" tabIndex={-1} onPress={dismissPicker} />
        <View accessibilityViewIsModal onAccessibilityEscape={dismissPicker} testID="yield-device-picker" style={styles.picker}>
          <View style={styles.pickerHeader}>
            <Text role="heading" aria-level={2} style={styles.pickerTitle}>Select device</Text>
            <Pressable ref={closePicker} accessibilityRole="button" accessibilityLabel="Close picker"
              onPress={dismissPicker} style={styles.pickerClose}>
              <X size={20} color={theme.textSecondary} />
            </Pressable>
          </View>
          <ScrollView style={styles.pickerList} contentContainerStyle={styles.pickerItems} keyboardShouldPersistTaps="handled">
            {devices.map(item => {
              const selected = device?.deviceId === item.deviceId;
              return <PressableScale key={item.deviceId} accessibilityRole="button" accessibilityState={{ selected }}
                style={[styles.option, selected && styles.optionSelected]}
                onPress={() => { setSelection({ uid, deviceId: item.deviceId }); dismissPicker(); }}>
                <View style={styles.icon}><Cpu size={19} color={theme.primary} /></View>
                <View style={styles.copy}>
                  <Text style={styles.bold}>{item.name}</Text>
                  <Text style={styles.secondary}>{item.activeCrop || 'No active crop'}</Text>
                </View>
                {selected && <Check size={18} color={theme.primary} />}
              </PressableScale>;
            })}
          </ScrollView>
        </View>
      </View>
    </Modal>
  </PageScrollView>;
}

function YieldEstimate({ device, uid, styles, theme }) {
  const [edited, setEdited] = useState({});
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const running = useRef(false);
  const readings = useSensorData(managedSetId(device.deviceId));
  const { values, sources } = buildYieldReadings(GROWTH_SENSOR_FIELDS, device, device.activeCrop, readings, edited);
  const modelFields = GROWTH_SENSOR_FIELDS.filter(field => field.requiredRange);
  const fields = GROWTH_SENSOR_FIELDS.filter(field => field.requiredRange || values[field.key] !== undefined);
  const assumed = modelFields.filter(({ key }) => !['device', 'entered'].includes(sources[key])).length;
  const summary = assumed ? `${assumed} ${assumed === 1 ? 'sensor uses a reference value' : 'sensors use reference values'}.` : 'Required readings are available.';

  async function estimate() {
    const isCurrent = captureAuthSession(uid);
    if (running.current || !isCurrent()) return;
    setResult(null);
    setError('');
    const payload = buildGrowthInput(device.activeCrop, values);
    if (!payload) { setError('Enter valid temperature, humidity, pH, and TDS readings.'); return; }
    running.current = true;
    setLoading(true);
    try {
      const response = await predictGrowth(payload);
      if (!isCurrent()) return;
      if (response?.success && response.prediction) {
        setResult({ ...response.prediction, local: response.localSimulation === true, assumed });
      } else setError('Yield prediction is unavailable. Try again in a moment.');
    } catch {
      if (isCurrent()) setError('Yield prediction is unavailable. Try again in a moment.');
    } finally {
      running.current = false;
      if (isCurrent()) setLoading(false);
    }
  }

  return <View style={styles.workspace}>
    <View style={[styles.card, styles.readingsCard]}>
      <View style={styles.split}>
        <View style={styles.copy}>
          <Text role="heading" aria-level={2} style={styles.heading}>Sensor readings</Text>
          <Text style={styles.secondary}>{summary}</Text>
        </View>
        <Action compact label={editing ? 'Done' : 'Edit readings'} styles={styles} disabled={loading} onPress={() => setEditing(value => !value)} />
      </View>
      <View style={styles.grid}>
        {fields.map(({ key, label }) => <View key={key} style={styles.reading}>
          <Text style={styles.secondary}>{label}</Text>
          {editing ? <TextInput accessibilityLabel={label} keyboardType="numeric" editable={!loading} value={String(values[key] ?? '')}
            onChangeText={value => { setEdited(current => ({ ...current, [key]: value })); setResult(null); setError(''); }} style={styles.input} />
            : <Text style={styles.value}>{typeof values[key] === 'number' ? Number(values[key].toFixed(2)) : values[key] || '—'}</Text>}
          <Text style={sources[key] === 'device' ? styles.live : styles.secondary}>{sourceLabels[sources[key]]}</Text>
        </View>)}
      </View>
    </View>
    <View style={[styles.card, styles.estimateCard]}>
      <View style={styles.split}>
        <View style={styles.icon}><Sprout size={19} color={theme.primary} /></View>
        <Text role="heading" aria-level={2} style={[styles.heading, styles.copy]}>{result?.local ? 'Local harvest estimate' : 'Harvest estimate'}</Text>
      </View>
      {result ? <>
        <Text style={styles.resultValue}>{result.harvestTime || 'Unavailable'}</Text>
        {result.assumed ? <Text style={styles.secondary}>Uses {result.assumed} {result.assumed === 1 ? 'reference reading' : 'reference readings'}. Check actual conditions before acting.</Text> : null}
        {!result.assumed && result.growthStatus ? <Text style={styles.bold}>{result.growthStatus}</Text> : null}
        {!result.assumed && result.recommendations?.map((item, index) => <Text key={index} style={styles.secondary}>• {item}</Text>)}
      </> : null}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      <Action label={loading ? 'Estimating…' : result ? 'Estimate again' : 'Estimate harvest'} primary styles={styles} onPress={estimate} disabled={loading} />
    </View>
  </View>;
}

function Action({ label, onPress, styles, primary, compact, disabled }) {
  return <PressableScale accessibilityRole="button" disabled={disabled} style={[styles.button, primary && styles.primary,
    compact && styles.compact, disabled && styles.disabled]} onPress={onPress}>
    <Text style={[styles.buttonText, primary && styles.primaryText]}>{label}</Text>
  </PressableScale>;
}

const makeStyles = (theme, wide) => StyleSheet.create({
  page: { maxWidth: 1100, paddingTop: spacing.sm, paddingBottom: spacing.xxl, gap: spacing.md },
  intro: { gap: spacing.xs },
  back: { alignSelf: 'flex-start', minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  link: { ...typography.bodySmall, color: theme.primary, fontWeight: '700' },
  title: { ...typography.display, color: theme.text },
  heading: { ...typography.h3, color: theme.text },
  secondary: { ...typography.bodySmall, color: theme.textSecondary },
  bold: { ...typography.body, color: theme.text, fontWeight: '700' },
  copy: { flex: 1, minWidth: 0, gap: spacing.xs },
  card: { backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.xl, padding: wide ? spacing.lg : spacing.md, gap: spacing.md },
  deviceRow: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.lg, backgroundColor: theme.surfaceLight, padding: spacing.sm },
  icon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: borderRadius.md, backgroundColor: theme.activeTint },
  pickerOverlay: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: theme.overlay },
  picker: { width: '100%', maxWidth: 460, maxHeight: '80%', backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.xl },
  pickerHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, paddingTop: spacing.xs, paddingLeft: spacing.md, paddingRight: spacing.xs },
  pickerTitle: { ...typography.h2, flex: 1, color: theme.text },
  pickerClose: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: borderRadius.md },
  pickerList: { flexGrow: 0, flexShrink: 1 },
  pickerItems: { gap: spacing.sm, padding: spacing.md, paddingTop: spacing.sm },
  option: { minHeight: 56, flexDirection: 'row', alignItems: 'center', padding: spacing.sm, gap: spacing.sm, borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.md },
  optionSelected: { borderColor: theme.primary, backgroundColor: theme.activeTint },
  workspace: { flexDirection: wide ? 'row' : 'column', gap: spacing.md, alignItems: wide ? 'flex-start' : 'stretch' },
  readingsCard: wide ? { flex: 1.6, minWidth: 0 } : undefined,
  estimateCard: wide ? { flex: 1, minWidth: 0 } : undefined,
  split: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  reading: { flexGrow: 1, flexBasis: '46%', minWidth: 0, padding: spacing.sm, gap: spacing.xs, backgroundColor: theme.surfaceLight, borderWidth: 1, borderColor: theme.border, borderRadius: borderRadius.md },
  value: { ...typography.h3, color: theme.text },
  live: { ...typography.bodySmall, color: theme.success },
  input: { ...typography.body, minHeight: 44, color: theme.text, backgroundColor: theme.surface, paddingHorizontal: spacing.sm, borderWidth: 1, borderColor: theme.borderStrong, borderRadius: borderRadius.sm },
  button: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: theme.borderStrong, borderRadius: borderRadius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  compact: { paddingHorizontal: spacing.sm, flexShrink: 1 },
  primary: { backgroundColor: theme.primary, borderColor: theme.primary },
  buttonText: { ...typography.bodySmall, ...buttonLabelAlignment, color: theme.primary, fontWeight: '700' },
  primaryText: { color: theme.adapt('#111914', '#FFFFFF') },
  disabled: { opacity: 0.5 },
  resultValue: { ...typography.h2, color: theme.primary },
  error: { ...typography.bodySmall, color: theme.danger },
});
